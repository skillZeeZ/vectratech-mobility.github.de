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
  review_invited_at TEXT,
  terms_version TEXT, -- akzeptierte AGB-Fassung (Online-Buchung)
  coupon TEXT, -- eingelöster Gutscheincode
  coupon_discount REAL, -- bei der Buchung festgeschriebener Rabatt in €
  coupon_service TEXT, -- Leistung, für die der Rabatt gilt
  group_code TEXT, -- Mehrfachbuchung (mehrere Fahrzeuge): Code der ersten Buchung der Gruppe, sonst NULL
  approved_at TEXT, -- Remote-Start-Anfrage freigegeben (Bezahlfrist läuft ab hier), sonst NULL
  list_price REAL, -- bei der Buchung festgeschriebener Listenpreis in € (ohne Gutschein)
  price_service TEXT, -- Leistung, für die list_price gilt
  manual_via TEXT, -- von Hand als bezahlt markiert: ueberweisung | bar | sonstiges (Migration 024)
  custom_title TEXT, -- sonstige Leistung (service = custom): eigener Titel, Preis in list_price (Migration 025)
  parked_at TEXT, -- „zu verschieben“ geparkt (ISO-Zeit), sonst NULL (Migration 026)
  parked_slot TEXT, -- bei „Slot freigeben“ der Original-Slot "YYYY-MM-DD H"; hour steht dann als -id Platzhalter (Migration 026)
  UNIQUE (date, hour)
);
CREATE INDEX IF NOT EXISTS idx_bookings_group ON bookings (group_code);

-- Rate-Limits (Login, Buchung, Code-Abfrage); Einträge älter als 1 h werden automatisch gelöscht
CREATE TABLE IF NOT EXISTS hits (
  key TEXT    NOT NULL,
  ts  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS hits_key_ts ON hits (key, ts);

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
  cancelled_at  TEXT NOT NULL,
  snapshot      TEXT
);
CREATE INDEX IF NOT EXISTS cancellations_date ON cancellations (date);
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

-- Rückerstattungen (Migration 027): write-ahead – erst 'pending' mit Betrags-Deckel, dann Anbieter-Aufruf,
-- dann 'erstattet'/'fehlgeschlagen'. Beträge in ganzen Cent. source_ref = Deckel-Schlüssel je Zahlungsquelle.
CREATE TABLE IF NOT EXISTS refunds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL,
  source TEXT NOT NULL,              -- 'stripe' | 'sumup' | 'sumup-tap' | 'manuell'
  source_ref TEXT,
  provider TEXT,                     -- 'Stripe' | 'SumUp' | 'manuell'
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EUR',
  status TEXT NOT NULL,              -- 'pending' | 'erstattet' | 'fehlgeschlagen'
  provider_refund_id TEXT,
  reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_refunds_code ON refunds (code);
CREATE INDEX IF NOT EXISTS idx_refunds_ref ON refunds (source_ref);

-- Conversion-Trichter (Migration 028): anonyme Tageszähler der Buchungsseite – 'slot' = Termin ausgewählt,
-- 'form' = Dateneingabe begonnen. Nur Tag + Stufe + Anzahl (+ volle Stunde des ersten Ereignisses), nichts über den Besucher; „Gebucht“ kommt aus bookings.
CREATE TABLE IF NOT EXISTS funnel_days (
  day TEXT NOT NULL,                 -- JJJJ-MM-TT (deutsche Zeit)
  stage TEXT NOT NULL,               -- 'slot' | 'form'
  n INTEGER NOT NULL DEFAULT 0,
  first_at TEXT,                     -- JJJJ-MM-TTTHH:00:00.000Z
  PRIMARY KEY (day, stage)
);
-- Teil-Indizes für die Abfrage „gebucht" in src/funnel.js (Migration 029)
CREATE INDEX IF NOT EXISTS idx_bookings_funnel ON bookings (created_at) WHERE terms_version IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cancellations_funnel ON cancellations (created_at) WHERE reason = 'storniert';

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT
);

-- Maschinelle Übersetzungen freigegebener Bewertungen (Workers AI), pro Bewertung und Sprache
CREATE TABLE IF NOT EXISTS review_translations (
  review_id INTEGER NOT NULL,
  lang TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT,
  PRIMARY KEY (review_id, lang)
);

-- Gutscheincodes (Admin → Gutscheine). services: kommagetrennte Leistungs-IDs
CREATE TABLE IF NOT EXISTS coupons (
  code TEXT PRIMARY KEY,
  amount REAL NOT NULL,
  services TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  valid_until TEXT,
  max_uses INTEGER,
  note TEXT,
  created_at TEXT,
  min_vehicles INTEGER -- gilt erst ab so vielen Fahrzeugen in einer Buchung (NULL = immer)
);

-- LiveCockpit: FIN zu manuell freigeschalteten Fahrzeugen (die öffentliche Freigabeliste enthält nur den Code)
CREATE TABLE IF NOT EXISTS lc_vins (
  code TEXT PRIMARY KEY,
  vin TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);

-- Elektronische Widerrufsfunktion (§ 356a BGB): eingegangene Widerrufserklärungen samt Zeitpunkt
CREATE TABLE IF NOT EXISTS withdrawals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,      -- Eingang (UTC)
  name TEXT NOT NULL,
  email TEXT NOT NULL,           -- für die Eingangsbestätigung
  contract TEXT NOT NULL,        -- Angaben des Kunden zum Vertrag
  lang TEXT,
  booking_code TEXT,             -- gefundene Buchung, sonst NULL
  confirmed_at TEXT              -- Eingangsbestätigung verschickt
);
