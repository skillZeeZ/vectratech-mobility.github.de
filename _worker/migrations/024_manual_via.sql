-- Von Hand als bezahlt markiert (Admin „💶 Als bezahlt“): Zahlungsweg ueberweisung | bar | sonstiges
-- für Protokoll, Statistik und CSV „Einnahmen“ (sonst „nicht erfasst“)
ALTER TABLE bookings ADD COLUMN manual_via TEXT;
