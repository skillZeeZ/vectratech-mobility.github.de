-- Kundenbewertungen (Startseite/Buchungsseite), Freigabe durch den Admin.
-- verified_source: link (Bewertungslink aus der Abschluss-Mail), mail (Bestätigungslink an die Buchungs-E-Mail), admin (manuell gesetzt)
CREATE TABLE IF NOT EXISTS reviews (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at      TEXT NOT NULL,
  name            TEXT NOT NULL,
  email           TEXT,
  rating          INTEGER NOT NULL,
  text            TEXT NOT NULL,
  lang            TEXT,
  status          TEXT NOT NULL DEFAULT 'neu',
  verified        INTEGER NOT NULL DEFAULT 0,
  verified_source TEXT,
  verified_at     TEXT,
  booking_code    TEXT,
  match_code      TEXT,
  confirm_sent_at TEXT,
  consent_at      TEXT
);
CREATE INDEX IF NOT EXISTS reviews_status ON reviews (status, created_at);
-- höchstens eine verifizierte Bewertung pro Auftrag
CREATE UNIQUE INDEX IF NOT EXISTS reviews_booking ON reviews (booking_code) WHERE booking_code IS NOT NULL;
-- Bilder: im Browser verkleinert (JPEG, ohne EXIF), base64 (D1: max. 2 MB pro Zeile)
CREATE TABLE IF NOT EXISTS review_images (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id  INTEGER NOT NULL,
  mime       TEXT NOT NULL,
  data       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS review_images_review ON review_images (review_id);
