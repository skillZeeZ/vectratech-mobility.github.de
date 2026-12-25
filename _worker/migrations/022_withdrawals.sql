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
