-- Leistungsauswahl (2026-12): bestehende Datenbanken bekommen die Spalte nachträglich
ALTER TABLE bookings ADD COLUMN service TEXT;
