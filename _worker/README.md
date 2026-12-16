# Terminbuchung – Cloudflare Worker

Backend der Buchungsseite `terminbuchung/`: Buchungen, Zahlungen (Stripe/SumUp), Mails (Resend), Admin-API, Push, LiveCockpit-Freischaltung.
Daten in Cloudflare D1 `vectratech-termine` (EU).

Der Ordner beginnt mit `_`, damit GitHub Pages ihn nicht als Webseite ausliefert.

## Deploy
```
cd _worker
npm ci            # einmalig
npx wrangler deploy
```
Erst den Worker deployen, wenn die Seite neue API-Felder braucht; Seitenänderungen, die der alte Worker falsch verstehen würde, erst danach mergen.

## Geheimnisse
Nie ins Repo. Secrets per `npx wrangler secret put <NAME>` (u. a. ADMIN_PASSWORD, RESEND_API_KEY, STRIPE_SECRET_KEY, SUMUP_API_KEY, CATALOG_PEPPER, GH_GATE_TOKEN, VAPID_PRIVATE_JWK, RESEND_WEBHOOK_SECRET, RESEND_RECEIVE_KEY).
Lokal: `.dev.vars` (gitignored).

## Datenbank
`schema.sql` + `migrations/` (in Reihenfolge, remote: `npx wrangler d1 execute vectratech-termine --remote --file migrations/<datei>.sql`).
