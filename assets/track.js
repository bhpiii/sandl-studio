// Tells the team, in Discord, what visitors do: arriving, every tap, leaving.
// Sends to the checkout server (checkout-worker/src/track.js), which writes the messages.
//
// It must never get in the way of the site: nothing waits for it and every failure is ignored.
// Taps are collected and sent together every few seconds, and when the visitor leaves,
// so a busy visitor is a few messages rather than one per tap.
//
// Your own visits: open the site once with ?me=1 on this device and it stops reporting you.
// ?me=0 turns it back on. Card details are typed inside Stripe's own box, which this cannot see.
(function () {
  try {
    var API = 'https://pay.sandl.studio/track';
    var q = location.search;

    function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }

    if (/[?&]me=1\b/.test(q)) set('sandl.me.v1', '1');
    if (/[?&]me=0\b/.test(q)) set('sandl.me.v1', null);
    if (get('sandl.me.v1')) return;
    if (navigator.globalPrivacyControl) return;

    var vid = get('sandl.vid.v1');
    var returning = !!vid;
    if (!vid) {
      vid = Math.random().toString(36).slice(2, 10);
      set('sandl.vid.v1', vid);
    }

    var t0 = Date.now();
    var queue = [];
    function add(ev) { ev.t = Date.now() - t0; if (queue.length < 40) queue.push(ev); }

    function flush() {
      if (!queue.length) return;
      var body = JSON.stringify({ vid: vid, returning: returning, page: location.pathname, events: queue.splice(0) });
      // sendBeacon survives the page closing; text/plain keeps it a simple request with no CORS pre-check
      try { if (navigator.sendBeacon && navigator.sendBeacon(API, new Blob([body], { type: 'text/plain' }))) return; } catch (e) {}
      try { fetch(API, { method: 'POST', body: body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(function () {}); } catch (e) {}
    }

    function label(el) {
      var s = el.getAttribute('data-track') || el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '';
      if (!s.trim()) { var img = el.querySelector && el.querySelector('img[alt]'); if (img) s = img.alt; }
      return s.replace(/\s+/g, ' ').trim().slice(0, 60);
    }

    add({ e: 'land', path: location.pathname + location.hash, ref: document.referrer, q: q });

    document.addEventListener('click', function (e) {
      var el = e.target && e.target.closest && e.target.closest('[data-track], a, button, label, summary, [role="button"]');
      if (!el) return;
      add({ e: 'click', label: label(el), href: el.tagName === 'A' ? el.href : '' });
    }, true);

    document.addEventListener('change', function (e) {
      var el = e.target;
      if (!el || el.tagName !== 'SELECT') return;
      var opt = el.options[el.selectedIndex];
      add({ e: 'pick', label: el.getAttribute('aria-label') || el.name || '', value: opt ? opt.text : el.value });
    }, true);

    var away = false;
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { if (!away) { away = true; add({ e: 'away' }); } flush(); }
      else if (away) { away = false; add({ e: 'back' }); }
    });
    window.addEventListener('pagehide', flush);

    setTimeout(flush, 3000); // the arrival shows up within a few seconds
    setInterval(flush, 10000);
  } catch (e) {}
})();
