-- Zahlungslinks mit eigenem Betrag (Zusatzzahlung zu einer Buchung)
CREATE TABLE IF NOT EXISTS extra_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_code TEXT NOT NULL,
  date TEXT,                      -- Termindatum beim Anlegen (für die Statistik, falls die Buchung später gelöscht wird)
  amount REAL NOT NULL,
  title TEXT,
  status TEXT NOT NULL DEFAULT 'offen', -- offen | bezahlt | storniert
  provider TEXT,
  checkout_id TEXT,
  created_at TEXT NOT NULL,
  paid_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_extra_booking ON extra_payments (booking_code);
CREATE INDEX IF NOT EXISTS idx_extra_checkout ON extra_payments (checkout_id);
