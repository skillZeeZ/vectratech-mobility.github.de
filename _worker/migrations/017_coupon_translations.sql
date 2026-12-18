-- Gutscheine (im Admin verwaltbar), Gutschein pro Buchung und Cache für übersetzte Bewertungen
ALTER TABLE bookings ADD COLUMN coupon TEXT;
ALTER TABLE bookings ADD COLUMN coupon_discount REAL;
ALTER TABLE bookings ADD COLUMN coupon_service TEXT;
CREATE TABLE IF NOT EXISTS coupons (
  code TEXT PRIMARY KEY,
  amount REAL NOT NULL,
  services TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  valid_until TEXT,
  max_uses INTEGER,
  note TEXT,
  created_at TEXT
);
INSERT OR IGNORE INTO coupons (code, amount, services, active, note, created_at) VALUES ('VECTRABESTAND15', 15, 'fullscreen_only', 1, 'Bestandskunden', '2026-12-18T00:00:00Z');
INSERT OR IGNORE INTO coupons (code, amount, services, active, note, created_at) VALUES ('VECTRABESTAND20', 20, 'fullscreen_only', 1, 'Bestandskunden', '2026-12-18T00:00:00Z');
CREATE TABLE IF NOT EXISTS review_translations (
  review_id INTEGER NOT NULL,
  lang TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT,
  PRIMARY KEY (review_id, lang)
);
