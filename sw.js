/* Service worker: оболочка приложения и каталог работают без сети.
   Строки __VERSION__ и __PRECACHE__ подставляет scripts/postbuild.ts при сборке. */
const VERSION = '__VERSION__';
const SHELL = __PRECACHE__;
const CACHE = 'fs-' + VERSION;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('fs-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Ответ из кэша сразу, а свежую версию докачиваем в фоне.
function staleWhileRevalidate(req, key) {
  return caches.open(CACHE).then((cache) =>
    cache.match(key || req).then((hit) => {
      const net = fetch(req).then((res) => { if (res.ok) cache.put(key || req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    }));
}

// Сначала сеть, при сбое кэш (для каталога: свежие данные важнее).
function networkFirst(req) {
  return fetch(req)
    .then((res) => { if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone())); return res; })
    .catch(() => caches.match(req));
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // API только по сети, заявки не кэшируем

  if (req.mode === 'navigate') {
    // `/app...` это рабочая часть, остальное главная страница. Оба документа лежат в кэше.
    const page = url.pathname === '/app' || url.pathname.startsWith('/app/') ? '/app/index.html' : '/index.html';
    e.respondWith(staleWhileRevalidate(new Request(page), page));
    return;
  }
  if (url.pathname === '/catalog.json') { e.respondWith(networkFirst(req)); return; }
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()));
      return res;
    })));
    return;
  }
  e.respondWith(staleWhileRevalidate(req));
});
