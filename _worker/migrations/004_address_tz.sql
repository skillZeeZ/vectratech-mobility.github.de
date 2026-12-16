-- Rechnungsadresse (Pflicht), Zeitzone des Kunden (Ortszeit in Mails) und Erinnerungsmail-Status
ALTER TABLE bookings ADD COLUMN street TEXT;
ALTER TABLE bookings ADD COLUMN zip TEXT;
ALTER TABLE bookings ADD COLUMN city TEXT;
ALTER TABLE bookings ADD COLUMN state TEXT;
ALTER TABLE bookings ADD COLUMN country TEXT;
ALTER TABLE bookings ADD COLUMN tz TEXT;
ALTER TABLE bookings ADD COLUMN reminder_sent TEXT;
