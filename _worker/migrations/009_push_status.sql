-- Ergebnis des letzten Push-Versands je Gerät (zur Fehlersuche)
ALTER TABLE push_subs ADD COLUMN last_status INTEGER;
ALTER TABLE push_subs ADD COLUMN last_error TEXT;
ALTER TABLE push_subs ADD COLUMN last_at TEXT;
