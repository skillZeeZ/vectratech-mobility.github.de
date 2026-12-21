-- Mehrere Fahrzeuge in einer Buchung (2026-12): je Fahrzeug eine Zeile (eigener Termin, Code, Leistung, VIN),
-- verbunden über group_code (= Code der ersten Zeile, auch auf der ersten Zeile selbst). Bezahlt wird gemeinsam
-- (gleiche checkout_id auf allen Zeilen). Einzelbuchungen: group_code bleibt NULL.
ALTER TABLE bookings ADD COLUMN group_code TEXT;
CREATE INDEX IF NOT EXISTS idx_bookings_group ON bookings (group_code);
