-- Fahrgestellnummer (Pflicht bei "Freischaltung CarPlay Fullscreen View"), Sprache (de/en),
-- Ort (remote/vorort) und Zahlweise (online/vorort = bar oder Karte beim Termin)
ALTER TABLE bookings ADD COLUMN vin TEXT;
ALTER TABLE bookings ADD COLUMN lang TEXT;
ALTER TABLE bookings ADD COLUMN location TEXT;
ALTER TABLE bookings ADD COLUMN pay_method TEXT;
