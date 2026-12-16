-- Mailverlauf pro Buchung (ausgehende Mails an Kunden + Antworten der Kunden)
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_code TEXT,
  direction TEXT NOT NULL,          -- 'out' = an den Kunden, 'in' = Antwort des Kunden
  from_addr TEXT,
  to_addr TEXT,
  subject TEXT,
  body TEXT,
  created_at TEXT NOT NULL,
  read_at TEXT,                     -- nur für eingehende: wann im Admin gelesen
  resend_id TEXT UNIQUE             -- eingehende Mail-ID von Resend (gegen Doppelte)
);
CREATE INDEX IF NOT EXISTS idx_messages_booking ON messages (booking_code, created_at);
