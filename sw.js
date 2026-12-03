// Offline support: keep the app's own files so it opens without a connection.
// Network first for the app files (so updates arrive), cache as the fallback.
const CACHE = 'our-diary-v5';
const FILES = ['./', './index.html', './style.css?v=5', './app.js?v=5', './art.js', './config.js', './vendor/preact-htm.js', './manifest.webmanifest', './icons/icon-180.png', './icons/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === location.origin;
  const font = url.hostname.endsWith('googleapis.com') || url.hostname.endsWith('gstatic.com');
  if (!same && !font) return;
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: false }).then((r) => r || caches.match(req, { ignoreSearch: true })).then((r) => r || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)))
  );
});
