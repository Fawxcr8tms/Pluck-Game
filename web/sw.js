/** Lets STYX open without a connection. Always asks the network first, so an update shows up on the next visit. */
const CACHE = 'styx-2';
const SHELL = ['/', '/styles.css', '/app.js', '/art.js', '/plans.js', '/wallet.js', '/local-wallet.js', '/vault.js', '/install.js', '/deliver.js', '/grabber/recording.js', '/grabber/spotter.js', '/grabber/encode.js', '/vendor/gifenc.js', '/fonts/fredoka-600.woff2', '/fonts/quicksand.woff2', '/icons/icon-192.png', '/manifest.webmanifest'];

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const key = e.request.mode === 'navigate' ? '/' : url.pathname; // never file away ?paid=… links
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(key, copy))); }
    return res;
  }).catch(async () => (await caches.match(key)) ?? Response.error()));
});
