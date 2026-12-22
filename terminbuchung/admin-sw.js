// Service Worker der Admin-Web-App: hält die App-Oberfläche offline bereit.
// Daten (API) werden nie zwischengespeichert – die kommen immer frisch vom Server.
const CACHE = 'vt-admin-v31';
const SHELL = ['admin.html', 'admin.js', 'admin.css', 'styles.css', 'config.js', 'admin.webmanifest',
  'app-icons/icon-180.png', 'app-icons/icon-192.png', 'app-icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Push-Benachrichtigungen (neue Buchung, Kundenantwort, Zahlung)
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'VectraTech', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'VectraTech Termine', {
    body: d.body || '', tag: d.tag, renotify: Boolean(d.tag), icon: 'app-icons/icon-192.png', badge: 'app-icons/icon-192.png',
    data: { url: new URL(d.url || 'admin.html', self.registration.scope).href },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || new URL('admin.html', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => c.url.includes('admin'));
    if (open) { open.navigate(url).catch(() => {}); return open.focus(); }
    return self.clients.openWindow(url);
  }));
});

// Netzwerk zuerst (immer die neueste Version), bei Funkloch aus dem Speicher
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
