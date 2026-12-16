-- Archiv gelöschter Aufträge (Storno durch Admin, abgelaufene Reservierungen) für die Statistik.
-- Nur was die Auswertung braucht; Kontaktdaten außer dem Namen werden nicht übernommen.
CREATE TABLE IF NOT EXISTS cancellations (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  code          TEXT NOT NULL,
  date          TEXT NOT NULL,
  hour          INTEGER NOT NULL,
  name          TEXT,
  service       TEXT,
  price         REAL,
  status_before TEXT,
  payment_status TEXT,
  pay_method    TEXT,
  location      TEXT,
  checkout_id   TEXT,
  paid_amount   REAL,
  online_amount REAL,
  reason        TEXT NOT NULL,
  created_at    TEXT,
  cancelled_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS cancellations_date ON cancellations (date);
