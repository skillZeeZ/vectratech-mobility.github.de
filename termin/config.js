// Adresse des Cloudflare-Workers (Backend der Terminbuchung), ohne / am Ende.
// Beim lokalen Testen automatisch der lokale Worker.
window.TERMIN_API = location.hostname === 'localhost'
  ? 'http://localhost:8787'
  : 'https://vectratech-termine.WORKERS-SUBDOMAIN.workers.dev';
