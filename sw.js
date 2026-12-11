/* 落音 PianoFall v4.0 service worker
   目标：核心页面离线可用；Basic Pitch 等大文件首次使用后缓存。
   注意：GitHub Pages 子路径部署时必须用相对路径。 */
const VERSION = 'luoyin-v4.25.0'; // v4.25：智能扒谱 v2（节拍引擎/转写接线/跟原曲练习）；CORE 语义不变
const CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './js/config.js',
  './js/songs.js',
  './js/songs-extra.js',
  './js/songs-more.js',
  './js/songs-library.js',
  './js/songs-full.js',
  './js/songs-long.js',
  './js/songs-famous.js',
  './js/songs-filter.js',
  './js/import.js',
  './js/practice-tools.js',
  './assets/favicon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/maskable-512-v2.png',
  './assets/apple-touch-icon.png',
  './assets/og-image.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      // 绕开 HTTP/CDN 缓存：v4.20.0 曾把 CDN 的旧 songs-long 钉进新 SW 缓存
      .then((cache) => cache.addAll(CORE.map((u) => new Request(new URL(u, self.location.href).href, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // HTML 走网络优先，保证更新及时；离线时回退缓存
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    event.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(VERSION).then((cache) => cache.put(req, copy));
        return res;
      }).catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
    );
    return;
  }

  // 静态资源：stale-while-revalidate —— 先回缓存，同时后台拉新。
  // 旧版是纯 cache-first，新 HTML + 旧 JS 会一直卡在混合版本（122 首/小字组）。
  event.respondWith(
    caches.match(req).then((hit) => {
      const network = fetch(req).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(VERSION).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => hit);
      return hit || network;
    })
  );
});
