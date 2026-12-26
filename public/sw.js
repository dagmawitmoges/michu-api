// Network first; fall back to the last copy when offline. API calls are cached for browsing offline.
const C = 'michu-v2';
self.addEventListener('install', (e) => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== C).map((x) => caches.delete(x)))).then(() => clients.claim())));
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || r.url.includes('/api/admin') || r.url.includes('/api/host') || r.url.includes('/api/auth') || r.url.includes('key=') || r.url.includes('code=')) return;
  e.respondWith(fetch(r).then((res) => { if (res.ok && new URL(r.url).origin === location.origin) { const c = res.clone(); caches.open(C).then((x) => x.put(r, c)); } return res; }).catch(() => caches.match(r).then((m) => m || new Response('Offline', { status: 503 }))));
});
