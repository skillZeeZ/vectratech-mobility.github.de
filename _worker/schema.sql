CREATE TABLE IF NOT EXISTS bookings (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code       TEXT    NOT NULL UNIQUE,
  date       TEXT    NOT NULL,
  hour       INTEGER NOT NULL,
  name       TEXT    NOT NULL,
  email      TEXT    NOT NULL,
  phone      TEXT,
  note       TEXT,
  created_at TEXT    NOT NULL,
  status     TEXT    NOT NULL DEFAULT 'offen',
  admin_note TEXT,
  service    TEXT,
  payment_status TEXT,
  paid_at    TEXT,
  checkout_id TEXT,
  reschedules INTEGER NOT NULL DEFAULT 0,
  vin TEXT,
  lang TEXT,
  location TEXT,
  pay_method TEXT,
  street TEXT,
  zip TEXT,
  city TEXT,
  state TEXT,
  country TEXT,
  tz TEXT,
  reminder_sent TEXT,
  onsite_amount REAL,
  onsite_tx TEXT,
  UNIQUE (date, hour)
);

-- Rate-Limits (Login, Buchung, Code-Abfrage); Einträge älter als 1 h werden automatisch gelöscht
CREATE TABLE IF NOT EXISTS hits (
  key TEXT    NOT NULL,
  ts  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS hits_key_ts ON hits (key, ts);
