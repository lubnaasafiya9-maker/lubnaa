// keeps the game playable offline once a recipe has been opened
const C = 'cafe-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== C).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || /^\/(api|dashboard)/.test(u.pathname)) return;
  const keep = r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(C).then(k => k.put(e.request, c))); } return r; };
  if (/^\/(food|fonts|icons)\//.test(u.pathname)) e.respondWith(caches.match(e.request).then(h => h || fetch(e.request).then(keep)));
  else e.respondWith(fetch(e.request).then(keep).catch(() => caches.match(e.request, { ignoreSearch: true }).then(h => h || Response.error())));
});
