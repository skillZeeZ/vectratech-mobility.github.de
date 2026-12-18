-- Gutscheincode pro Buchung und Cache für übersetzte Bewertungen
ALTER TABLE bookings ADD COLUMN coupon TEXT;
CREATE TABLE IF NOT EXISTS review_translations (
  review_id INTEGER NOT NULL,
  lang TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT,
  PRIMARY KEY (review_id, lang)
);
