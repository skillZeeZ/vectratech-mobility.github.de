-- Welche AGB-Fassung der Kunde bei der Online-Buchung akzeptiert hat (Checkbox Pflicht). NULL = manuell angelegt/vor Einführung.
ALTER TABLE bookings ADD COLUMN terms_version TEXT;
