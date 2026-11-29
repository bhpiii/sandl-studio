(function () {
  var shop = window.SANDL_SHOP || { hats: [] };
  var body = document.body;
  var root = body.getAttribute('data-root') || '';

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function tbc(text) {
    return text ? esc(text) : '<span class="tbc">To be confirmed</span>';
  }
  function price(hat) {
    if (typeof hat.price !== 'number' || !hat.currency) return 'Price to be confirmed';
    try {
      return new Intl.NumberFormat('en-GB', {
        style: 'currency', currency: hat.currency,
        minimumFractionDigits: Number.isInteger(hat.price) ? 0 : 2
      }).format(hat.price);
    } catch (e) {
      return hat.currency + ' ' + hat.price;
    }
  }
  function validLink(url) {
    return /^https:\/\/(buy\.stripe\.com|checkout\.stripe\.com)\//.test(url || '');
  }
  // In-page Stripe checkout is on when the server address and a publishable key are set
  function checkoutOn() {
    var c = shop.checkout;
    return !!(c && c.api && /^pk_(test|live)_/.test(c.publishableKey || ''));
  }
  // Shipping zone for the checkout: uk | europe | world. First guess comes from the visitor's time zone.
  var ZONE_NAMES = { uk: 'UK', europe: 'Europe', world: 'rest of world' };
  var shipZone = (function () {
    try { var saved = localStorage.getItem('sandl-zone'); if (ZONE_NAMES[saved]) return saved; } catch (e) {}
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    if (/^Europe\/(London|Belfast|Jersey|Guernsey|Isle_of_Man)$/.test(tz)) return 'uk';
    if (/^Europe\//.test(tz) && !/^Europe\/(Moscow|Minsk|Kaliningrad|Samara|Volgograd|Kirov|Astrakhan|Saratov|Ulyanovsk)$/.test(tz)) return 'europe';
    if (/^Atlantic\/(Reykjavik|Faroe|Canary|Madeira|Azores)$/.test(tz)) return 'europe';
    return 'world';
  })();
  var starting = false; // true from tapping buy until the checkout appears (or fails)
  var live = {}; // stock reported by the checkout server: available | reserved | sold
  var refreshers = [];

  // One of: sold, reserved, available, soon
  function state(hat) {
    if (hat.soldOut || live[hat.slug] === 'sold') return 'sold';
    if (typeof hat.price !== 'number') return 'soon';
    if (checkoutOn()) return live[hat.slug] === 'reserved' ? 'reserved' : 'available';
    if (validLink(hat.paymentLink)) return 'available';
    return 'soon';
  }
  var STATUS = { sold: 'Sold out', reserved: 'Sold out', available: 'Available', soon: 'Coming soon' };

  function frame(img, eager) {
    if (!img) return '<div class="frame"><div class="placeholder">Photo to come</div></div>';
    return '<div class="frame"><img src="' + esc(root + img.src) + '" alt="' + esc(img.alt || '') + '"' +
      ' width="1200" height="1600" decoding="async"' + (eager ? ' fetchpriority="high"' : ' loading="lazy"') + '></div>';
  }

  /* ---------- Hats grid inside the opened shop ---------- */
  function renderGrid(list) {
    list.innerHTML = shop.hats.map(function (hat) {
      var s = state(hat);
      var label = hat.name + ', ' + STATUS[s];
      return '<li><a class="hat-card' + (s === 'sold' ? ' is-sold-card' : '') + '" href="' + esc(root + 'hats/' + hat.slug + '/') + '" data-slug="' + esc(hat.slug) + '" aria-label="' + esc(label) + '">' +
        frame(hat.images[0], false) +
        '<span class="hat-meta" aria-hidden="true"><span>' + esc(hat.name) + '</span><span class="price">' +
          (s === 'sold' || s === 'reserved' ? STATUS[s] : '') + '</span></span>' +
        '</a></li>';
    }).join('');
  }

  function findHat(slug) {
    return shop.hats.filter(function (h) { return h.slug === slug; })[0];
  }

  /* Name, price, buy button and details: shared by the in-page panel and the hat pages */
  function detailsHTML(hat, headingTag) {
    var s = state(hat);
    var button;
    if (s === 'available' && checkoutOn()) {
      button = '<button class="buy" type="button" data-buy="' + esc(hat.slug) + '">buy</button>' +
        '';
    } else if (s === 'available') {
      button = '<a class="buy" href="' + esc(hat.paymentLink) + '">buy</a>' +
        '';
    } else if (s === 'reserved') {
      button = '<button class="buy" type="button" disabled>Sold out</button>';
    } else {
      button = '<button class="buy" type="button" disabled>' + (s === 'sold' ? 'Sold out' : 'Coming soon') + '</button>';
    }
    if (s === 'available' && checkoutOn()) {
      // The visible text is a plain span; the real menu sits invisibly on top of it, so it opens the phone's own picker
      button = '<label class="ship-to">ship to <span class="ship-zone"><span data-zone-name>' + ZONE_NAMES[shipZone] + '</span> &#9662;' +
        '<select data-zone aria-label="Ship to">' + Object.keys(ZONE_NAMES).map(function (k) {
          return '<option value="' + k + '"' + (k === shipZone ? ' selected' : '') + '>' + ZONE_NAMES[k] + '</option>';
        }).join('') + '</select></span></label>' + button;
    }
    button += '<p class="buy-error" role="alert" hidden></p>';
    var rows = (hat.measurements || []).filter(function (r) { return r[1]; }).map(function (r) {
      return '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>';
    }).join('');
    var extra = (hat.notes ? '<p>' + esc(hat.notes) + '</p>' : '') +
      (rows ? '<dl>' + rows + '</dl>' : '') +
      (shop.delivery ? '<p class="quiet">' + esc(shop.delivery) + '</p>' : '');
    return '<div class="details">' +
        '<' + headingTag + ' class="hat-name" tabindex="-1">' + esc(hat.name) + '</' + headingTag + '>' +
        '<p class="price">' + esc(price(hat)) + '</p>' +
        (s === 'sold' || s === 'reserved' ? '<p class="status' + (s === 'sold' ? ' is-sold' : '') + '">' + STATUS[s] + '</p>' : '') +
        (hat.description ? '<p class="description">' + esc(hat.description) + '</p>' : '') +
        button +
        (extra ? '<div class="info">' + extra + '</div>' : '') +
      '</div>';
  }

  /* ---------- In-page Stripe checkout ----------
     Our own form in sandL's style. Stripe supplies only the secure fields inside it
     (address, card, Apple Pay / Google Pay), styled to match by APPEARANCE below. */
  var STRIPE_JS = 'https://js.stripe.com/endive/stripe.js'; // matches the Stripe account's API version
  var stripeReady = null, embedded = null, mounted = [];
  var openSession = null; // the checkout this buyer has open, so it can be released if they back out

  var APPEARANCE = {
    theme: 'stripe',
    labels: 'above',
    variables: {
      fontFamily: 'ui-monospace, "SF Mono", Menlo, "Courier New", monospace',
      fontSizeBase: '14px',
      fontWeightNormal: '400',
      colorPrimary: '#2a2a2a',
      colorText: '#363636',
      colorTextSecondary: '#76746f',
      colorTextPlaceholder: '#a9a7a2',
      colorBackground: '#ffffff',
      colorDanger: '#a3261c',
      borderRadius: '0px',
      spacingUnit: '4px',
      gridRowSpacing: '14px',
      gridColumnSpacing: '12px'
    },
    rules: {
      '.Input': { border: '1px solid #e6e4df', boxShadow: 'none', padding: '12px' },
      '.Input:focus': { borderColor: '#2a2a2a', boxShadow: 'none' },
      '.Input--invalid': { borderColor: '#a3261c', boxShadow: 'none' },
      '.Label': { fontSize: '12px', letterSpacing: '0', textTransform: 'none', color: '#76746f', marginBottom: '6px' },
      '.Tab': { border: '1px solid #e6e4df', boxShadow: 'none' },
      '.Tab:focus': { boxShadow: 'none' },
      '.Tab--selected, .Tab--selected:hover, .Tab--selected:focus': { borderColor: '#2a2a2a', boxShadow: 'none' },
      '.AccordionItem': { border: '1px solid #e6e4df', boxShadow: 'none' },
      '.Block': { border: '1px solid #e6e4df', boxShadow: 'none' },
      '.CheckboxInput': { border: '1px solid #e6e4df', boxShadow: 'none' },
      '.Error': { fontSize: '12px' }
    }
  };
  var FONTS = [{ cssSrc: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500&display=swap' }];

  function loadStripe() {
    if (!stripeReady) {
      stripeReady = new Promise(function (resolve, reject) {
        var tag = document.createElement('script');
        tag.src = STRIPE_JS;
        tag.onload = function () { resolve(window.Stripe(shop.checkout.publishableKey)); };
        tag.onerror = function () { stripeReady = null; reject(new Error('Checkout could not load. Please check your connection and try again.')); };
        document.head.appendChild(tag);
      });
    }
    return stripeReady;
  }
  // A random id for this browser, so a buyer who goes back and taps Buy again keeps their hold
  function buyerToken() {
    try {
      var t = localStorage.getItem('sandl-buyer');
      if (!t) { t = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now(); localStorage.setItem('sandl-buyer', t); }
      return t;
    } catch (e) {
      return window.__sandlBuyer || (window.__sandlBuyer = String(Math.random()).slice(2) + Date.now());
    }
  }
  function api(path, body) {
    var opts = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {};
    return fetch(shop.checkout.api + path, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) { var e = new Error(data.error || 'Checkout could not start. Please try again.'); e.state = data.state; throw e; }
        return data;
      });
    });
  }
  function destroyCheckout() {
    // Backed out without paying: free the hat now rather than holding it for 30 minutes
    if (openSession) { api('/release', { sessionId: openSession, token: buyerToken() }).catch(function () {}); openSession = null; }
    mounted.forEach(function (el) { try { el.destroy(); } catch (e) {} });
    mounted = []; embedded = null;
    document.querySelectorAll('.hero.is-checkout').forEach(function (h) { h.classList.remove('is-checkout'); });
    document.querySelectorAll('.hat-panel.is-paying').forEach(function (p) { p.classList.remove('is-paying'); });
  }
  function refreshAll() { refreshers.forEach(function (fn) { fn(); }); }

  // £54 rather than £54.00, to match the prices on the site
  function money(x) {
    if (!x || typeof x.minorUnitsAmount !== 'number') return '';
    var n = x.minorUnitsAmount / 100;
    try {
      return new Intl.NumberFormat('en-GB', { style: 'currency', currency: (shop.hats[0] && shop.hats[0].currency) || 'GBP', minimumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
    } catch (e) { return x.amount; }
  }

  function checkoutHTML(hat) {
    var img = (hat.images || [])[0];
    var testMode = /^pk_test_/.test(shop.checkout.publishableKey);
    return '<button type="button" class="checkout-back">&larr; Back</button>' +
      '<div class="co">' +
        '<aside class="co-summary" aria-label="Your order">' +
          (img ? '<div class="co-photo"><img src="' + esc(root + img.src) + '" alt="' + esc(img.alt || '') + '"></div>' : '') +
          '<div class="co-summary-text">' +
            '<p class="co-name">' + esc(hat.name) + '</p>' +
            '<dl class="co-lines">' +
              '<div><dt>Hat</dt><dd data-co="subtotal">' + esc(price(hat)) + '</dd></div>' +
              '<div><dt>Shipping</dt><dd data-co="shipping">&nbsp;</dd></div>' +
              '<div class="co-total"><dt>Total</dt><dd data-co="total">&nbsp;</dd></div>' +
            '</dl>' +
          '</div>' +
        '</aside>' +
        '<form class="co-form" novalidate>' +
          '<div class="co-express" hidden>' +
            '<div class="co-express-mount"></div>' +
            '<p class="co-or"><span>Or pay by card</span></p>' +
          '</div>' +
          '<section class="co-step"><h3 class="co-heading">Contact</h3>' +
            '<label class="co-field"><span>Email</span>' +
              '<input type="email" name="email" autocomplete="email" inputmode="email" required></label>' +
          '</section>' +
          '<section class="co-step"><h3 class="co-heading">Delivery</h3><div class="co-ship"></div></section>' +
          '<section class="co-step"><h3 class="co-heading">Payment</h3><div class="co-pay"></div></section>' +
          '<button type="submit" class="buy co-submit" disabled>Loading…</button>' +
          '<p class="buy-error co-error" role="alert" hidden></p>' +
          '<p class="buy-note">Secure payment by Stripe.' + (testMode ? ' Test mode: no real money is taken.' : '') + '</p>' +
        '</form>' +
      '</div>';
  }

  function startCheckout(btn, hat) {
    var details = btn.closest('.details');
    var err = details.querySelector('.buy-error');
    if (starting) return;
    starting = true;
    btn.disabled = true; btn.textContent = 'Opening checkout…'; err.hidden = true;

    // Never leave the button stuck on "Opening checkout…": after 25 seconds say so and let them try again
    var slow = new Promise(function (_, reject) {
      setTimeout(function () { reject(new Error('Checkout is taking too long to open. Please check your connection and tap buy again.')); }, 25000);
    });
    Promise.race([Promise.all([loadStripe(), api('/checkout', { slug: hat.slug, token: buyerToken(), zone: shipZone })]), slow]).then(function (r) {
      var stripe = r[0], data = r[1];
      starting = false;
      destroyCheckout();
      openSession = data.sessionId;
      var checkout = stripe.initCheckoutElementsSdk({
        clientSecret: data.clientSecret,
        elementsOptions: { appearance: APPEARANCE, fonts: FONTS }
      });
      embedded = checkout;

      var box = document.createElement('div');
      box.className = 'checkout';
      box.innerHTML = checkoutHTML(hat);
      details.hidden = true;
      details.parentNode.insertBefore(box, details.nextSibling);
      var hero = box.closest('.hero');
      if (hero) hero.classList.add('is-checkout');
      var panel = box.closest('.hat-panel');
      if (panel) { panel.classList.add('is-paying'); panel.scrollTop = 0; }
      var top = box.getBoundingClientRect().top + window.pageYOffset - 16;
      if (window.pageYOffset > top) window.scrollTo(0, Math.max(0, top));

      var form = box.querySelector('.co-form');
      var submit = box.querySelector('.co-submit');
      var coErr = box.querySelector('.co-error');
      var email = form.querySelector('input[name="email"]');
      var busy = false;
      function showError(msg) { coErr.textContent = msg; coErr.hidden = !msg; }
      function payLabel(session) { return 'Pay ' + money(session && session.total && session.total.total); }
      function setTotals(session) {
        if (!session || !session.total) return;
        box.querySelector('[data-co="subtotal"]').textContent = money(session.total.subtotal);
        var sr = session.total.shippingRate; box.querySelector('[data-co="shipping"]').textContent = (sr && sr.minorUnitsAmount === 0) || sr === 0 ? 'Free' : money(sr);
        box.querySelector('[data-co="total"]').textContent = money(session.total.total);
        if (!busy) submit.textContent = payLabel(session);
      }
      function done(result) {
        if (result && result.type === 'success') { completed(details, hat, data.sessionId); return true; }
        busy = false; submit.disabled = false; submit.textContent = payLabel(actionsRef && actionsRef.getSession());
        showError((result && result.error && result.error.message) || 'Payment did not go through. Please check your details and try again.');
        return false;
      }

      box.querySelector('.checkout-back').addEventListener('click', function () {
        destroyCheckout(); box.remove(); details.hidden = false;
        btn.disabled = false; btn.textContent = 'buy'; btn.focus();
      });

      // Stripe's secure fields
      var ship = checkout.createShippingAddressElement();
      var pay = checkout.createPaymentElement({ layout: { type: 'tabs' }, wallets: { link: 'never' } });
      ship.mount(box.querySelector('.co-ship'));
      pay.mount(box.querySelector('.co-pay'));
      mounted.push(ship, pay);

      var actionsRef = null;
      checkout.on('change', setTotals);
      checkout.loadActions().then(function (res) {
        if (res.type !== 'success') throw (res.error || new Error('Checkout could not load.'));
        actionsRef = res.actions;
        setTotals(actionsRef.getSession());
        submit.disabled = false;

        // Apple Pay / Google Pay, shown only on devices that have them
        try {
          var express = checkout.createExpressCheckoutElement({
            buttonHeight: 48,
            buttonType: { applePay: 'buy', googlePay: 'buy' },
            buttonTheme: { applePay: 'black', googlePay: 'black' },
            paymentMethods: { applePay: 'always', googlePay: 'always', link: 'never', paypal: 'never', amazonPay: 'never', klarna: 'never' }
          });
          express.on('ready', function (ev) {
            var any = ev && ev.availablePaymentMethods && Object.keys(ev.availablePaymentMethods).some(function (k) { return ev.availablePaymentMethods[k]; });
            box.querySelector('.co-express').hidden = !any;
          });
          express.on('confirm', function (ev) {
            if (busy) return;  // never start a second payment while one is going through
            busy = true; showError(''); submit.disabled = true;
            Promise.resolve(actionsRef.confirm({ expressCheckoutConfirmEvent: ev, redirect: 'if_required' }))
              .then(done, function (e) { done({ type: 'error', error: e }); });
          });
          express.mount(box.querySelector('.co-express-mount'));
          mounted.push(express);
        } catch (e) { /* no express buttons: card form still works */ }
      }).catch(function (e) {
        showError((e && e.message) || 'Checkout could not load. Please try again.');
        submit.textContent = 'Unavailable';
      });

      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (busy || !actionsRef) return;
        showError('');
        var value = email.value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
          email.setAttribute('aria-invalid', 'true');
          showError('Please enter your email address so we can send your receipt.');
          email.focus();
          return;
        }
        email.removeAttribute('aria-invalid');
        busy = true; submit.disabled = true; submit.textContent = 'Paying…';
        Promise.resolve(actionsRef.updateEmail(value)).then(function (r) {
          if (r && r.type === 'error') return done(r);
          return actionsRef.confirm({ redirect: 'if_required' }).then(done);
        }).catch(function (e) { done({ type: 'error', error: e }); });
      });
    }).catch(function (e) {
      starting = false;
      if (e.state) { live[hat.slug] = e.state; }
      err.textContent = e.message || 'Checkout could not start. Please try again.';
      err.hidden = false;
      btn.disabled = !!e.state;
      btn.textContent = e.state === 'sold' || e.state === 'reserved' ? 'Sold out' : 'buy';
    });
  }
  function completed(details, hat, sessionId) {
    openSession = null; // paid: never release it
    // Record the sale, then ask how many are left (there may be more than one of this hat)
    var refreshStock = function () { return api('/stock?token=' + encodeURIComponent(buyerToken())).then(function (data) { live = data || live; refreshers.forEach(function (fn) { fn({ keepPanel: true }); }); }).catch(function () {}); };
    if (sessionId) api('/confirm', { sessionId: sessionId }).then(refreshStock, refreshStock); else refreshStock();
    // Keep Stripe's form (and its hidden Apple Pay frame) on the page for a few seconds, just hidden.
    // Removing it at once cut Apple Pay off before it could close its sheet, so the sheet spun forever.
    var old = details.parentNode.querySelector('.checkout');
    var els = mounted; mounted = []; embedded = null;
    document.querySelectorAll('.hero.is-checkout').forEach(function (h) { h.classList.remove('is-checkout'); });
    document.querySelectorAll('.hat-panel.is-paying').forEach(function (p) { p.classList.remove('is-paying'); });
    if (old) { old.hidden = true; old.classList.remove('checkout'); }
    setTimeout(function () {
      els.forEach(function (el) { try { el.destroy(); } catch (e) {} });
      if (old) old.remove();
    }, 5000);
    var box = document.createElement('div');
    details.parentNode.insertBefore(box, (old || details).nextSibling);
    details.hidden = true;
    var panel = details.closest('.hat-panel');
    var img = (hat.images || [])[0];
    box.className = 'thanks';
    box.setAttribute('role', 'status');
    box.innerHTML =
      (img ? '<img class="thanks-icon" src="' + esc(root + img.src) + '" alt="">' : '') +
      '<h2 class="thanks-title" tabindex="-1">Thank you</h2>' +
      '<p>Your order for ' + esc(hat.name) + ' is confirmed.</p>';
    if (panel) {
      panel.classList.add('is-done');
      panel.scrollTop = 0;
    }
    window.scrollTo(0, 0);
    box.querySelector('.thanks-title').focus({ preventScroll: true });
    refreshers.forEach(function (fn) { fn({ keepPanel: true }); });
  }
  document.addEventListener('change', function (e) {
    if (!e.target.matches || !e.target.matches('[data-zone]') || !ZONE_NAMES[e.target.value]) return;
    shipZone = e.target.value;
    try { localStorage.setItem('sandl-zone', shipZone); } catch (err) {}
    document.querySelectorAll('[data-zone]').forEach(function (sel) { sel.value = shipZone; });
    document.querySelectorAll('[data-zone-name]').forEach(function (el) { el.textContent = ZONE_NAMES[shipZone]; });
  });
  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-buy]');
    if (!btn || btn.disabled) return;
    var hat = findHat(btn.getAttribute('data-buy'));
    if (hat) startCheckout(btn, hat);
  });

  /* ---------- Home: the white side grows over the film to show the hats ----------
     Closed: film on the left, a narrow white column on the right with "Purchase hats".
     Open:   the white column slides left over most of the film; a strip of film stays visible.
     The address bar shows #hats or #hat-01, so Back closes things and links can be shared. */
  // One photo at a time. They slide sideways; on a phone the photo follows your finger.
  function slidesHTML(imgs) {
    var html = '<div class="slides" role="group" aria-roledescription="carousel" aria-label="Photos of the hat"><div class="track">' +
      imgs.map(function (im, i) {
        return '<img src="' + esc(root + im.src) + '" alt="' + esc(im.alt || '') + '" decoding="async"' + (i ? ' aria-hidden="true"' : '') + ' draggable="false">';
      }).join('') + '</div></div>';
    if (imgs.length > 1) html += '<div class="slide-nav"><button type="button" class="slide-prev" aria-label="Previous photo">&larr;</button>' +
      '<span class="slide-count" aria-live="polite">1 / ' + imgs.length + '</span>' +
      '<button type="button" class="slide-next" aria-label="Next photo">&rarr;</button></div>';
    return html;
  }
  function setupSlides(box) {
    var slides = box.querySelector('.slides');
    var track = box.querySelector('.track');
    var imgs = box.querySelectorAll('.track img');
    if (!track || imgs.length < 2) return;
    var i = 0, n = imgs.length, count = box.querySelector('.slide-count');
    function place(px) { track.style.transform = 'translate3d(calc(' + (-i * 100) + '% + ' + (px || 0) + 'px), 0, 0)'; }
    function show(k) {
      i = Math.max(0, Math.min(n - 1, k));
      track.classList.remove('is-dragging');
      place(0);
      imgs.forEach(function (im, j) { if (j === i) im.removeAttribute('aria-hidden'); else im.setAttribute('aria-hidden', 'true'); });
      count.textContent = (i + 1) + ' / ' + n;
    }
    box.querySelector('.slide-prev').addEventListener('click', function () { show(i === 0 ? n - 1 : i - 1); });
    box.querySelector('.slide-next').addEventListener('click', function () { show(i === n - 1 ? 0 : i + 1); });
    var x0 = null, y0 = 0, dx = 0, moved = false, w = 1;
    slides.addEventListener('pointerdown', function (e) {
      x0 = e.clientX; y0 = e.clientY; dx = 0; moved = false; w = slides.clientWidth || 1;
      track.classList.add('is-dragging');
    });
    slides.addEventListener('pointermove', function (e) {
      if (x0 === null) return;
      dx = e.clientX - x0;
      if (!moved && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(e.clientY - y0)) { moved = true; try { slides.setPointerCapture(e.pointerId); } catch (_) {} }
      if (!moved) return;
      // Resist at the ends, like pulling past the last page of a magazine
      var edge = (i === 0 && dx > 0) || (i === n - 1 && dx < 0);
      place(edge ? dx / 3 : dx);
    });
    function end() {
      if (x0 === null) return;
      x0 = null;
      if (!moved) { track.classList.remove('is-dragging'); show(i === n - 1 ? 0 : i + 1); return; }  // a tap moves on
      show(Math.abs(dx) > w * 0.18 ? (dx < 0 ? i + 1 : i - 1) : i);
    }
    slides.addEventListener('pointerup', end);
    slides.addEventListener('pointercancel', function () { if (x0 !== null) { x0 = null; show(i); } });
    box.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') show(i + 1);
      if (e.key === 'ArrowLeft') show(i - 1);
    });
  }

  function setupShop(stage) {
    var aside = stage.querySelector('.shop');
    var rail = stage.querySelector('.shop-rail');
    var room = stage.querySelector('.shop-room');
    var gridView = stage.querySelector('.room-grid');
    var list = stage.querySelector('#hat-grid');
    var panel = stage.querySelector('.hat-panel');
    var openBtn = stage.querySelector('.shop-open');
    var closeBtn = stage.querySelector('.shop-close');
    var shade = stage.querySelector('.film-shade');
    var current = null, lastCard = null, isOpen = false, resetLater;

    // The closed column: first hat's photo and a short line underneath
    var first = shop.hats[0];
    var firstImg = first && (first.images || [])[0];
    var railPhoto = stage.querySelector('#rail-photo');
    if (railPhoto && firstImg) railPhoto.innerHTML = '<img src="' + esc(root + firstImg.src) + '" alt="" decoding="async">';
    var railNote = stage.querySelector('#rail-note');
    if (railNote) railNote.textContent = shop.hats.length + (shop.hats.length === 1 ? ' hat' : ' hats') + (shop.delivery ? '. ' + shop.delivery : '');

    list.style.setProperty('--n', Math.max(1, Math.min(shop.hats.length, 5)));
    renderGrid(list);

    function setOpen(on) {
      if (on === isOpen) return;
      isOpen = on;
      // Opening the shop: start fetching Stripe now, so buy opens the checkout faster
      if (on && checkoutOn()) loadStripe().catch(function () {});
      stage.classList.toggle('is-open', on);
      openBtn.setAttribute('aria-expanded', String(on));
      room.inert = !on;
      rail.inert = on;
      shade.tabIndex = -1;
    }
    function showGrid() {
      destroyCheckout();
      current = null;
      panel.hidden = true;
      panel.innerHTML = '';
      panel.classList.remove('is-done', 'is-paying');
      gridView.hidden = false;
      aside.classList.remove('is-hat');
    }
    function showHat(hat) {
      destroyCheckout();
      current = hat;
      var img = (hat.images || [])[0];
      panel.innerHTML =
        (shop.hats.length > 1 ? '<button type="button" class="panel-close">&lt;- all hats</button>' : '') +
        '<div class="panel-icon">' + (img ? slidesHTML(hat.images) : '<div class="placeholder">Photo to come</div>') + '</div>' +
        detailsHTML(hat, 'h2');
      panel.classList.remove('is-done', 'is-paying');
      panel.hidden = false;
      gridView.hidden = true;
      aside.classList.add('is-hat');
      panel.scrollTop = 0;
      setupSlides(panel);
      var pc = panel.querySelector('.panel-close'); if (pc) pc.addEventListener('click', function () { go('hats'); });
    }
    function sync() {
      var key = decodeURIComponent(location.hash.slice(1));
      var hat = findHat(key);
      var wasOpen = isOpen;
      if (hat) {
        clearTimeout(resetLater);
        // Same hat still sitting in the faded-out panel: show it as it was, on the photo they left it on
        var kept = current === hat && !panel.hidden && !panel.classList.contains('is-paying') && !panel.classList.contains('is-done');
        if (!kept) showHat(hat);
        setOpen(true);
        panel.querySelector('.hat-name').focus({ preventScroll: true });
      }
      else if (key === 'hats') {
        setOpen(true); showGrid();
        var back = lastCard && list.querySelector('[data-slug="' + lastCard + '"]');
        if (wasOpen || back) (back || closeBtn).focus({ preventScroll: true });
      }
      else {
        // Leave everything in place while the panel fades out, so nothing jumps or shrinks.
        setOpen(false);
        if (wasOpen) openBtn.focus({ preventScroll: true });
        // A finished or half-done payment is cleared once it has faded, so the next visit starts fresh
        clearTimeout(resetLater);
        resetLater = setTimeout(function () {
          if (!isOpen && (panel.classList.contains('is-paying') || panel.classList.contains('is-done'))) showGrid();
        }, 900);
      }
    }
    // pushedHere: this visit added the shop to the browser history, so Close can simply step back.
    // Otherwise (reopened tab, shared link, in-app browsers) stepping back could leave the site or do nothing.
    var pushedHere = false;
    function closeNow() {
      history.replaceState(null, '', location.pathname + location.search);
      pushedHere = false;
      sync();
    }
    function go(key) {
      var inShop = history.state && history.state.shop;
      if (!key) {
        if (inShop && pushedHere) {
          pushedHere = false;
          history.back();
          // Some browsers ignore or delay the step back: close anyway
          setTimeout(function () { if (isOpen && location.hash) closeNow(); }, 400);
          return;
        }
        closeNow();
        return;
      } else if (inShop) {
        history.replaceState({ shop: true }, '', '#' + key);
      } else {
        history.pushState({ shop: true }, '', '#' + key);
        pushedHere = true;
      }
      sync();
    }

    // One hat: open straight to it
    openBtn.addEventListener('click', function () { go(shop.hats.length === 1 ? shop.hats[0].slug : 'hats'); });
    closeBtn.addEventListener('click', function () { go(''); });
    shade.addEventListener('click', function () { go(''); });
    list.addEventListener('click', function (e) {
      var card = e.target.closest('.hat-card');
      if (!card || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      lastCard = card.getAttribute('data-slug');
      go(lastCard);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !isOpen) return;
      if (embedded) return; // mid-payment: use Back inside the form
      go(current && shop.hats.length > 1 ? 'hats' : '');
    });
    window.addEventListener('popstate', function () { if (!location.hash) pushedHere = false; sync(); });
    sync();

    refreshers.push(function (opts) {
      renderGrid(list);
      // New stock news: swap only the name/price/buy part, never the photos, and never while a checkout is opening
      if (!current || (opts && opts.keepPanel) || embedded || starting) return;
      var old = panel.querySelector('.details');
      if (!old) return;
      var tmp = document.createElement('div');
      tmp.innerHTML = detailsHTML(current, 'h2');
      old.parentNode.replaceChild(tmp.firstChild, old);
    });
  }

  /* ---------- Hat page (direct links such as /hats/hat-01/) ---------- */
  function renderProduct(main, slug) {
    var hat = findHat(slug);
    if (!hat) {
      main.innerHTML = '<p class="notice">This hat could not be found. <a href="' + esc(root) + '#hats">Back to hats</a></p>';
      return;
    }
    document.title = hat.name + ' — sandL';
    var imgs = hat.images || [];
    var thumbs = imgs.length > 1 ? '<ul class="thumbs" aria-label="More photos">' + imgs.map(function (img, i) {
      return '<li><button type="button" data-i="' + i + '" aria-current="' + (i === 0) + '" aria-label="Show photo ' + (i + 1) + ' of ' + imgs.length + '">' +
        '<img src="' + esc(root + img.src) + '" alt="" decoding="async"></button></li>';
    }).join('') + '</ul>' : '';

    main.innerHTML =
      '<article class="product">' +
        '<div class="gallery">' + frame(imgs[0], true) + thumbs + '</div>' +
        detailsHTML(hat, 'h1') +
      '</article>';
    refreshers.push(function (opts) {
      if (opts && opts.keepPanel) return;
      if (embedded) return;
      var old = main.querySelector('.details');
      var tmp = document.createElement('div');
      tmp.innerHTML = detailsHTML(hat, 'h1');
      old.parentNode.replaceChild(tmp.firstChild, old);
    });

    var mainImg = main.querySelector('.gallery .frame img');
    main.querySelectorAll('.thumbs button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var img = imgs[+btn.getAttribute('data-i')];
        mainImg.src = root + img.src;
        mainImg.alt = img.alt || '';
        main.querySelectorAll('.thumbs button').forEach(function (b) { b.setAttribute('aria-current', String(b === btn)); });
      });
    });
  }

  var stage = document.getElementById('stage');
  if (stage) setupShop(stage);
  var product = document.getElementById('product');
  if (product) renderProduct(product, body.getAttribute('data-slug'));

  // Ask the checkout server which hats are sold or reserved
  if (checkoutOn()) {
    api('/stock?token=' + encodeURIComponent(buyerToken())).then(function (data) { live = data || {}; refreshAll(); }).catch(function () {});
  }

  // Coming back after a bank security check on another page: confirm with Stripe, then say thank you
  var paid = (location.search.match(/[?&]paid=(cs_[A-Za-z0-9_]+)/) || [])[1];
  if (paid && checkoutOn() && stage) {
    history.replaceState(null, '', location.pathname);
    api('/confirm', { sessionId: paid }).then(function (r) {
      var hat = r && r.status === 'complete' && findHat(r.slug);
      if (!hat) return;
      history.replaceState(null, '', location.pathname + '#' + hat.slug);
      window.dispatchEvent(new PopStateEvent('popstate'));
      var details = document.querySelector('.hat-panel .details');
      if (details) completed(details, hat, null);
    }).catch(function () {});
  }
})();
