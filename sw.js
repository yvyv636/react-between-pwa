/*
 * 反应之间 RE:ACT — Service Worker
 * 预缓存全部页面、脚本、字体与图标；离线时仍可运行六个实验。
 * 发布新版本时请同步递增 VERSION，并在 index.html 中更新资源查询字符串。
 */
const VERSION = '1.0.0';
const CACHE_NAME = 'react-between-' + VERSION;

const PRECACHE = [
  './',
  './index.html',
  './css/style.css?v=1.0.0',
  './js/data.js?v=1.0.0',
  './js/audio.js?v=1.0.0',
  './js/scene.js?v=1.0.0',
  './js/app.js?v=1.0.0',
  './manifest.webmanifest',
  './assets/fonts/noto-sans-sc.woff2',
  './assets/fonts/noto-serif-sc.woff2',
  './assets/fonts/dm-mono-400.woff2',
  './assets/fonts/dm-mono-500.woff2',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon.png',
  './assets/icons/favicon-32.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) {
        return Promise.all(PRECACHE.map(function (url) {
          return fetch(new Request(url, { cache: 'reload' })).then(function (response) {
            if (!response.ok) throw new Error('Precache failed: ' + url);
            return cache.put(url, response);
          });
        }));
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.map(function (key) {
          if (key.indexOf('react-between-') === 0 && key !== CACHE_NAME) {
            return caches.delete(key);
          }
          return undefined;
        }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isCacheable(response) {
  return response && response.ok && (response.type === 'basic' || response.type === 'default');
}

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try { url = new URL(request.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;

  /* 页面导航：联网时优先取最新版，断网时回退到缓存的下一页。 */
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(function (response) {
          if (isCacheable(response)) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(function (cache) { cache.put('./index.html', copy); });
          }
          return response;
        })
        .catch(function () {
          return caches.match('./index.html', { ignoreSearch: true }).then(function (cached) {
            return cached || caches.match('./');
          });
        })
    );
    return;
  }

  /* 静态资源：优先缓存，cache miss 时再去网络取并写回。 */
  event.respondWith(
    caches.match(request, { ignoreSearch: false }).then(function (cached) {
      if (cached) return cached;
      return fetch(request).then(function (response) {
        if (isCacheable(response)) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () {
        return new Response('', { status: 504, statusText: 'Offline' });
      });
    })
  );
});
