-- One row per checkout. status: held (being paid for) | sold | released (abandoned).
-- How many of each hat there are is set in src/catalog.js (quantity).
CREATE TABLE IF NOT EXISTS orders (
  session_id  TEXT PRIMARY KEY,
  slug        TEXT NOT NULL,
  token       TEXT,
  status      TEXT NOT NULL,
  held_until  INTEGER,
  created_at  INTEGER,
  sold_at     INTEGER
);
CREATE INDEX IF NOT EXISTS orders_slug_status ON orders (slug, status);
