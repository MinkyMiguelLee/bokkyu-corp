// 복규상사 회의실 서비스 워커 — 앱 셸 캐시, API는 항상 네트워크
const CACHE = 'bokkyu-corp-v5';
const SHELL = ['./', './index.html', './manifest.webmanifest',
  './assets/icons/ci-192.png', './assets/icons/ci-512.png',
  './assets/icons/apple-touch-icon.png', './assets/icons/ci-header.png',
  './assets/icons/favicon-32.png', './assets/icons/favicon-64.png',
  './assets/pixel/room.png',
  './assets/pixel/bokkyu-sit.png', './assets/pixel/bokkyu-idle.png', './assets/pixel/bokkyu-talk.png',
  './assets/pixel/bokkyu-walk.png', './assets/pixel/bokkyu-coffee-walk.png', './assets/pixel/bokkyu-coffee.png',
  './assets/pixel/yoonja-sit.png', './assets/pixel/yoonja-idle.png', './assets/pixel/yoonja-talk.png',
  './assets/pixel/yoonja-walk.png', './assets/pixel/yoonja-coffee-walk.png', './assets/pixel/yoonja-coffee.png',
  './assets/pixel/malsun-sit.png', './assets/pixel/malsun-idle.png', './assets/pixel/malsun-talk.png',
  './assets/pixel/malsun-walk.png', './assets/pixel/malsun-coffee-walk.png', './assets/pixel/malsun-coffee.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
  ).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // GitHub API 등은 네트워크 직행
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put('./index.html', copy));
      return res;
    }).catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy));
    return res;
  })));
});
