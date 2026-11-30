// sandL checkout server.
//
// GET  /stock            -> { "hat-01": "available" | "reserved" | "sold", ... }
// POST /checkout         { slug, token } -> { clientSecret, sessionId }  (holds the hat for ~30 min)
// POST /confirm          { sessionId }   -> { status, slug }  (marks the hat sold once Stripe says it is paid)
// POST /release          { sessionId, token } -> { ok }    (buyer backed out: close their checkout, free the hat now)
// POST /track            what one visitor did -> a message in Discord (see track.js)
//
// Each hat has a set number made (quantity in catalog.js). It can never oversell:
//  - Starting a checkout adds a hold in one conditional insert, which only succeeds while
//    (sold + held) is below the quantity. So the last hat can never go to two buyers.
//  - A hold is never released without first asking Stripe whether that checkout was paid.
//    So even if a buyer pays and closes the tab straight away, the sale still counts.

import { HATS, CURRENCY, ZONES } from './catalog.js';
import { report, announceSale } from './track.js';

const HOLD_SECONDS = 30 * 60 + 60; // Stripe's shortest checkout lifetime is 30 minutes

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    const cors = allowed.includes(origin)
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' }
      : {};
    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors } });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    // Visitor activity: always answer straight away; the Discord post carries on in the background
    if (request.method === 'POST' && new URL(request.url).pathname === '/track') {
      if (allowed.includes(origin) && env.DISCORD_WEBHOOK_URL) {
        const raw = (await request.text().catch(() => '')).slice(0, 20000);
        ctx.waitUntil(report(env, request, origin, raw).catch(e => console.error(e)));
      }
      return new Response(null, { status: 204, headers: cors });
    }

    if (!env.STRIPE_SECRET_KEY) return json({ error: 'Checkout is not configured yet.' }, 503);

    const { pathname } = new URL(request.url);
    try {
      if (request.method === 'GET' && pathname === '/stock') return json(await stock(env, String(new URL(request.url).searchParams.get('token') || '').slice(0, 64)));
      if (request.method === 'POST' && pathname === '/checkout') {
        if (!allowed.includes(origin)) return json({ error: 'Not allowed.' }, 403);
        const body = await request.json().catch(() => ({}));
        const out = await startCheckout(env, String(body.slug || ''), String(body.token || '').slice(0, 64), origin, String(body.zone || ''));
        return json(out.body, out.status);
      }
      if (request.method === 'POST' && pathname === '/release') {
        const body = await request.json().catch(() => ({}));
        return json(await release(env, String(body.sessionId || ''), String(body.token || '').slice(0, 64)));
      }
      if (request.method === 'POST' && pathname === '/confirm') {
        const body = await request.json().catch(() => ({}));
        return json(await confirm(env, String(body.sessionId || '')));
      }
      return json({ error: 'Not found.' }, 404);
    } catch (err) {
      console.error(err);
      return json({ error: 'Something went wrong. Please try again.' }, 500);
    }
  }
};

/* ---------- Stripe API (plain fetch, no SDK) ---------- */

function form(params, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(params)) {
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v === undefined || v === null) continue;
    if (typeof v === 'object') form(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

async function stripe(env, method, path, params) {
  const res = await fetch('https://api.stripe.com/v1' + path, {
    method,
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params ? form(params) : undefined
  });
  const data = await res.json();
  if (!res.ok) {
    const e = new Error(`Stripe ${method} ${path}: ${data.error && data.error.message}`);
    e.stripe = data.error;
    throw e;
  }
  return data;
}

/* ---------- Stock ---------- */
// One row per checkout in the "orders" table: status held | sold | released.

const now = () => Math.floor(Date.now() / 1000);

async function markSold(env, slug, sessionId) {
  const done = await env.DB.prepare("UPDATE orders SET status = 'sold', sold_at = ? WHERE session_id = ? AND status != 'sold'")
    .bind(now(), sessionId).run();
  let fresh = !!(done.meta && done.meta.changes === 1);
  // Paid but we had no record of the hold (should not happen): still count the sale
  if (!fresh) {
    const added = await env.DB.prepare("INSERT OR IGNORE INTO orders (session_id, slug, status, created_at, sold_at) VALUES (?, ?, 'sold', ?, ?)")
      .bind(sessionId, slug, now(), now()).run();
    fresh = !!(added.meta && added.meta.changes === 1);
  }
  // Only the first time this checkout is marked sold, so each sale is announced once
  if (fresh) await announceSale(env, slug, sessionId);
}

// Holds that have run out: ask Stripe what happened before letting the hat go.
async function settleExpired(env, slug) {
  const { results } = await env.DB.prepare("SELECT * FROM orders WHERE slug = ? AND status = 'held' AND held_until <= ?")
    .bind(slug, now()).all();
  for (const r of results) {
    // A checkout Stripe doesn't know (e.g. from test mode) can't have been paid: let it go
    const s = await stripe(env, 'GET', `/checkout/sessions/${r.session_id}`).catch(e => (e.stripe && e.stripe.code === 'resource_missing' ? { status: 'expired' } : Promise.reject(e)));
    if (s.status === 'complete') await markSold(env, slug, r.session_id);
    else if (s.status === 'open') await env.DB.prepare('UPDATE orders SET held_until = ? WHERE session_id = ?').bind(now() + 300, r.session_id).run();
    else await env.DB.prepare("UPDATE orders SET status = 'released' WHERE session_id = ? AND status = 'held'").bind(r.session_id).run();
  }
}

// token: the asking buyer's own holds don't count against them (so they never see their own hat as sold out)
async function counts(env, slug, token = '') {
  const r = await env.DB.prepare(
    "SELECT SUM(status = 'sold') AS sold, SUM(status = 'held' AND (token IS NULL OR token != ?)) AS held FROM orders WHERE slug = ?"
  ).bind(token, slug).first();
  return { sold: (r && r.sold) || 0, held: (r && r.held) || 0 };
}

function stateOf(hat, c) {
  if (c.sold >= hat.quantity) return 'sold';
  if (c.sold + c.held >= hat.quantity) return 'reserved';
  return 'available';
}

async function stock(env, token = '') {
  const out = {};
  for (const slug of Object.keys(HATS)) {
    await settleExpired(env, slug);
    out[slug] = stateOf(HATS[slug], await counts(env, slug, token));
  }
  return out;
}

/* ---------- Checkout ---------- */

async function startCheckout(env, slug, token, origin, zoneKey) {
  const zone = Object.prototype.hasOwnProperty.call(ZONES, zoneKey) ? ZONES[zoneKey] : null;
  if (!zone) return { status: 400, body: { error: 'Please refresh the page and try again.' } };
  const hat = HATS[slug];
  if (!hat || !token) return { status: 400, body: { error: 'Unknown hat.' } };

  await settleExpired(env, slug);

  // Same buyer starting again: close their earlier checkout first so it can't also be paid
  const { results: mine } = await env.DB.prepare("SELECT session_id FROM orders WHERE slug = ? AND token = ? AND status = 'held'")
    .bind(slug, token).all();
  for (const m of mine) {
    const old = await stripe(env, 'POST', `/checkout/sessions/${m.session_id}/expire`).catch(() => null);
    const check = old || await stripe(env, 'GET', `/checkout/sessions/${m.session_id}`);
    if (check.status === 'complete') await markSold(env, slug, m.session_id);
    else await env.DB.prepare("UPDATE orders SET status = 'released' WHERE session_id = ? AND status = 'held'").bind(m.session_id).run();
  }

  const before = stateOf(hat, await counts(env, slug));
  if (before === 'sold') return { status: 409, body: { error: 'Sorry, this hat has sold out.', state: 'sold' } };
  if (before === 'reserved') return { status: 409, body: { error: 'Sorry, this hat is sold out.', state: 'reserved' } };

  const expiresAt = now() + 30 * 60 + 30;
  const session = await stripe(env, 'POST', '/checkout/sessions', {
    ui_mode: 'elements', // our own checkout form, with Stripe's card fields inside it
    // Only used if the buyer's bank needs an extra check on another page; they come back here
    return_url: `${origin}/?paid={CHECKOUT_SESSION_ID}`,
    mode: 'payment',
    expires_at: expiresAt,
    line_items: { 0: { quantity: 1, price_data: { currency: CURRENCY, unit_amount: hat.amount, product_data: { name: hat.name } } } },
    metadata: { slug, zone: zoneKey },
    shipping_address_collection: { allowed_countries: Object.fromEntries(zone.countries.map((c, i) => [i, c])) },
    shipping_options: { 0: { shipping_rate_data: { type: 'fixed_amount', display_name: zone.label, fixed_amount: { amount: zone.amount, currency: CURRENCY } } } }
  });

  // Claim one only while sold + held is below the quantity. One statement, so it can't oversell.
  const claim = await env.DB.prepare(
    "INSERT INTO orders (session_id, slug, token, status, held_until, created_at) " +
    "SELECT ?, ?, ?, 'held', ?, ? WHERE (SELECT COUNT(*) FROM orders WHERE slug = ? AND status IN ('held', 'sold')) < ?"
  ).bind(session.id, slug, token, expiresAt + 60, now(), slug, hat.quantity).run();

  if (!claim.meta || claim.meta.changes !== 1) {
    await stripe(env, 'POST', `/checkout/sessions/${session.id}/expire`).catch(() => {});
    return { status: 409, body: { error: 'Sorry, this hat is sold out.', state: 'reserved' } };
  }

  return { status: 200, body: { clientSecret: session.client_secret, sessionId: session.id } };
}

// The buyer pressed Back or closed the shop: end their checkout now instead of holding the hat for 30 minutes.
// Only the buyer who started it (same token) can release it, and a paid checkout is never released.
async function release(env, sessionId, token) {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId) || !token) return { ok: false };
  const r = await env.DB.prepare("SELECT slug FROM orders WHERE session_id = ? AND token = ? AND status = 'held'").bind(sessionId, token).first();
  if (!r) return { ok: false };
  const ended = await stripe(env, 'POST', `/checkout/sessions/${sessionId}/expire`).catch(() => null);
  const s = ended || await stripe(env, 'GET', `/checkout/sessions/${sessionId}`);
  if (s.status === 'complete') { await markSold(env, r.slug, sessionId); return { ok: false, status: 'complete' }; }
  if (s.status === 'expired') await env.DB.prepare("UPDATE orders SET status = 'released' WHERE session_id = ? AND status = 'held'").bind(sessionId).run();
  return { ok: true };
}

async function confirm(env, sessionId) {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return { status: 'unknown' };
  const s = await stripe(env, 'GET', `/checkout/sessions/${sessionId}`);
  const slug = s.metadata && s.metadata.slug;
  if (s.status === 'complete' && HATS[slug]) await markSold(env, slug, s.id);
  return { status: s.status, slug: HATS[slug] ? slug : null };
}
