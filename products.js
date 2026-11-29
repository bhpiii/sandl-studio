/*
  sandL hats: every product detail lives in this file.

  EDITING A HAT
  - name, description, notes: plain text. Leave "" to show "to be confirmed".
  - price: a number in whole units, e.g. 120 or 95.50. Leave null until set.
  - currency: a three-letter code, e.g. "GBP", "EUR", "USD". Needed to show a price.
  - images: put photos in images/hats/ and list them here. The first is the main
    photo used in the grid. Leave the list empty to show a "Photo to come" placeholder.
    Every image needs alt text describing what is in the photo.
  - measurements: rows of [label, value]. Leave value "" to show "to be confirmed".
  - price: what the site SHOWS. What Stripe CHARGES is set in checkout-worker/src/catalog.js.
    Keep the two the same.
  - Sold out: with in-page checkout on, sold hats are marked automatically by the checkout
    server. soldOut: true still works as a manual override (e.g. a hat sold in person).
  - paymentLink: only used if in-page checkout is off. Paste a Stripe Payment Link there.

  ADDING OR RENAMING A HAT
  Each hat also has a page folder at hats/<slug>/index.html. If you add a hat or
  change a slug, copy one of those folders and change data-slug inside it.

  NOTHING SECRET GOES IN THIS FILE. Payment Links are public URLs.
  Never paste a Stripe secret key (sk_...) or restricted key anywhere on this site.
*/

window.SANDL_SHOP = {
  // In-page Stripe checkout. api: the checkout server's address. publishableKey: your Stripe
  // publishable key (pk_test_... while testing, pk_live_... when live). Both are safe to be public.
  // Leave publishableKey "" to turn in-page checkout off.
  checkout: {
    api: "https://pay.sandl.studio",
    publishableKey: "pk_live_51UZbkMB0ch5O68Qe5l3xCgKRQlWNxFTEQto0xyWwd9HtlbCB2eMGcPvQuqhn05wK4IH4XfWhEvL8DhLnIPpTgcyg00aIz84C9l"
  },

  // Delivery info shown under the buy button, one line each. Leave [] to show nothing.
  delivery: [
    "Free shipping, worldwide.",
    "Sent within 2 working days. UK delivery 2–4 working days, rest of the world 5–10 working days.",
    "Orders outside the UK may have import duties or taxes to pay on arrival."
  ],

  hats: [
    {
      id: "hat-01",
      slug: "hat-01",
      name: "Taga Hat",
      price: 60,
      currency: "GBP",
      description: "Handmade with wool and felted with fleece from the Jacob sheep flock in the South Devon countryside.",
      notes: "",
      images: [
        { src: "images/hats/hat-front-v2.png", alt: "The sandL hat from the front: black wool with a rough grey felted trim and curled ear flaps" },
        { src: "images/hats/hat-side-v2.png?v=2", alt: "The Taga Hat from the side, two grey felted ridges fanning up over the crown" },
        { src: "images/hats/hat-back-v2.png?v=2", alt: "The Taga Hat from the back, grey felted trim running round the navy wool and curling at the ears" }
      ],
      measurements: [
        ["Head circumference", ""],
        ["Depth", ""],
        ["Fit", ""]
      ],
      paymentLink: "",
      soldOut: false
    }
  ]
};
