// 画面か内容を直したら VERSION を上げる。同じドメインの他のアプリのキャッシュには触らない。
const VERSION = 'gihou-v2.6.0';
const ASSETS = ['./', 'index.html', 'style.css', 'app.js', 'store.js', 'measure.js', 'notes.js', 'kanji.js', 'manifest.json', 'mincho.woff2', 'icon-192.png', 'icon-512.png', 'data/shelf.bin',
  ...['terms1', 'terms2', 'terms3', 'sources', 'authors', 'eras', 'fixes', 'metrics', 'fixes2', 'book', 'plots', 'authors2', 'refs', 'books', 'classics', 'prizes'].map((n) => `data/${n}.js`)];
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('gihou-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
