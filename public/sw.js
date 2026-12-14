// Service worker : fonctionnement hors ligne + affichage des notifications push.
// __VERSION__ est remplacé par l'identifiant du commit à chaque publication : chaque version change le service worker.
const CACHE = 'menage-__VERSION__';
const ASSETS = ['./', 'index.html', 'style.css', 'app.js', 'schedule.js', 'store.js', 'config.js',
  'manifest.webmanifest', 'vendor/supabase.js', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Réseau d'abord pour avoir toujours la dernière version, cache en secours hors ligne.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // cache: 'no-cache' revalide auprès du serveur au lieu de réutiliser le cache HTTP (10 min sur GitHub Pages).
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((res) => {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match('index.html'))));
});

self.addEventListener('push', (e) => {
  let p = {};
  try { p = e.data.json(); } catch (_) { p = { body: e.data && e.data.text() }; }
  const title = p.title || 'Ménage';
  const body = p.body || '';
  e.waitUntil(self.registration.showNotification(title, {
    body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'menage-daily', data: { url: './' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
