// Visitor activity -> Discord.
//
// POST /track takes a small batch of things one visitor did (sent by assets/track.js on the site)
// and posts it to a Discord channel as one plain-English message. Sales are posted from the
// checkout code itself (announceSale), so a sale is reported even if the buyer's browser isn't.
//
// Nothing here can break the shop: the site never waits for it, and every failure is swallowed.
//
// Secrets (set with `npx wrangler secret put ...`):
//   DISCORD_WEBHOOK_URL        the activity channel
//   DISCORD_SALES_WEBHOOK_URL  optional: a separate channel for sales (falls back to the one above)

import { HATS, CURRENCY } from './catalog.js';

const LIVE_ORIGINS = ['https://sandl.studio', 'https://www.sandl.studio'];
const MAX_EVENTS = 40;

export async function report(env, request, origin, raw) {
  let d;
  try { d = JSON.parse(raw); } catch { return; }
  if (!d || !Array.isArray(d.events) || !d.events.length) return;

  const ua = request.headers.get('User-Agent') || '';
  if (/bot|crawl|spider|slurp|preview|headless|lighthouse/i.test(ua)) return;

  const cf = request.cf || {};
  const where = [cf.city, cf.country].filter(Boolean).join(', ') || 'location unknown';
  const vid = clean(d.vid, 8) || 'unknown';
  const who = d.returning ? 'Returning visitor' : 'New visitor';
  const test = LIVE_ORIGINS.includes(origin) ? '' : ' [test]';

  const lines = d.events.slice(0, MAX_EVENTS).map(phrase).filter(Boolean);
  if (!lines.length) return;

  const content =
    `**${who}**${test} · ${clean(where, 60)} · ${device(ua)}\n` +
    lines.join('\n') +
    `\n-# visitor ${vid} · ${clean(d.page, 80) || '/'}`;

  await post(env.DISCORD_WEBHOOK_URL, content);
}

export async function announceSale(env, slug, sessionId) {
  const hat = HATS[slug];
  const amount = hat && typeof hat.amount === 'number'
    ? new Intl.NumberFormat('en-GB', { style: 'currency', currency: CURRENCY.toUpperCase(), minimumFractionDigits: hat.amount % 100 ? 2 : 0 }).format(hat.amount / 100)
    : '';
  // The order id is Stripe's own, so it is shown exactly as Stripe shows it (to search for it there)
  const order = /^cs_[A-Za-z0-9_]+$/.test(sessionId) ? sessionId : '';
  const content =
    `**Sold:** ${clean(hat ? hat.name : slug, 60)}${amount ? ` · ${amount}` : ''}` +
    (order ? `\n-# order ${order}` : '');
  await post(env.DISCORD_SALES_WEBHOOK_URL || env.DISCORD_WEBHOOK_URL, content).catch(e => console.error(e));
}

/* ---------- wording ---------- */

function phrase(ev) {
  if (!ev || typeof ev !== 'object') return '';
  const at = clock(ev.t);
  switch (ev.e) {
    case 'land': {
      const from = host(ev.ref);
      const tag = clean(ev.q, 80);
      return `${at} arrived on ${clean(ev.path, 80) || '/'}` +
        (from ? ` from ${from}` : ' (direct)') +
        (tag ? ` · ${tag}` : '');
    }
    case 'click': {
      const label = clean(ev.label, 60) || 'something';
      const out = host(ev.href);
      return `${at} tapped “${label}”` + (out && !/sandl\.studio$/.test(out) ? ` → ${out}` : '');
    }
    case 'pick':
      return `${at} chose ${clean(ev.label, 40) || 'an option'}: ${clean(ev.value, 40)}`;
    case 'away':
      return `${at} left the page`;
    case 'back':
      return `${at} came back`;
    default:
      return '';
  }
}

function clock(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const m = Math.floor(s / 60);
  return `\`${m}:${String(s % 60).padStart(2, '0')}\``;
}

function device(ua) {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'unknown device';
  const app = /Instagram/.test(ua) ? 'Instagram app' : /musical_ly|BytedanceWebview|TikTok/.test(ua) ? 'TikTok app'
    : /FBAN|FBAV/.test(ua) ? 'Facebook app' : /Snapchat/.test(ua) ? 'Snapchat app'
    : /Edg\//.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome'
    : /Safari/.test(ua) ? 'Safari' : '';
  return app ? `${os}, ${app}` : os;
}

function host(url) {
  try { return url ? new URL(url).hostname.replace(/^www\./, '') : ''; } catch { return ''; }
}

// Anything a visitor's browser sent is untrusted: one line, short, and no Discord formatting or links.
function clean(s, max) {
  return String(s == null ? '' : s)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\\*_~`|>#\[\]()<@]/g, '')
    .replace(/https?:\/\//g, '')
    .trim()
    .slice(0, max);
}

async function post(url, content) {
  if (!url) return;
  const body = JSON.stringify({ content: content.slice(0, 1990), allowed_mentions: { parse: [] } });
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    if (res.status !== 429) return;
    // Discord's rate limit: wait as long as it asks (up to 5s), then try once more
    const wait = Math.min(5, Number((await res.json().catch(() => ({}))).retry_after) || 1);
    await new Promise(r => setTimeout(r, wait * 1000));
  }
}
