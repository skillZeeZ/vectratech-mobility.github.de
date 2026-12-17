-- Einstellungen, die im Admin änderbar sind (z. B. Vorlaufzeit)
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT
);
