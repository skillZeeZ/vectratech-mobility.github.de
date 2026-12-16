-- LiveCockpit-Freischaltung: Zeitpunkt, zu dem das Fahrzeug freigegeben wurde
ALTER TABLE bookings ADD COLUMN lc_approved_at TEXT;
