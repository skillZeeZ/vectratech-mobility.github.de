-- „Zu verschieben" (2026-12): Termine ohne neues Datum parken. parked_at = Zeitpunkt des Parkens (NULL = aktiv).
-- Bei „Slot freigeben" steht der Original-Slot in parked_slot ("YYYY-MM-DD H"); die Zeile belegt dann hour = -id
-- (Platzhalter, nie ein echter 0–23-Slot), damit der ursprüngliche Slot sofort wieder buchbar ist.
ALTER TABLE bookings ADD COLUMN parked_at TEXT;
ALTER TABLE bookings ADD COLUMN parked_slot TEXT;
