// 한 번 연 뒤에는 인터넷 없이도 열리게 함: 새 판을 먼저 받고, 못 받으면 저장해 둔 판을 씀
const C = 'fruits-v1', F = ['./', 'manifest.webmanifest', 'style.css', 'audio.js', 'rank.js', 'game.js', 'lib/planck.min.js', 'assets/crate.webp', 'assets/stall.webp', 'assets/icon-192.png', 'assets/fruits/fruit_0.webp', 'assets/fruits/fruit_1.webp', 'assets/fruits/fruit_2.webp', 'assets/fruits/fruit_3.webp', 'assets/fruits/fruit_4.webp', 'assets/fruits/fruit_5.webp', 'assets/fruits/fruit_6.webp', 'assets/fruits/fruit_7.webp', 'assets/fruits/fruit_8.webp', 'assets/fruits/fruit_9.webp', 'assets/fruits/fruit_10.webp', 'assets/font/do-hyeon-korean-400-normal.woff2', 'assets/font/do-hyeon-latin-400-normal.woff2'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(F))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('fruits-') && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put(e.request, k)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || (e.request.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
