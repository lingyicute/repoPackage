// Service Worker：让资源在第二次访问时直接从本地缓存读。
//
//   assets/ 下带内容哈希的文件（网格、贴图、动画、骨架）和 app/ 下的打包产物：永不变化，cache-first
//   图标、音效：可能被更新，stale-while-revalidate（先用缓存，后台刷新）
//   catalog.json、index.html：network-first，离线时回落到缓存。
//     catalog 里写着带哈希的资源文件名，不能比 index.html 旧，否则发布新版后旧文件已被删除，会 404
//   带 Range 的请求（<audio> 会发）不拦截：Cache API 存不了 206，Safari 也不接受 SW 回的整包 200
const VERSION = 'v2';
const IMMUTABLE = `sky-immutable-${VERSION}`;
const MUTABLE = `sky-mutable-${VERSION}`;
const HASHED = /\/(assets\/(m|t|a)\/[^/]+\.[0-9a-f]{8}\.\w+|app\/.+)$/;
const SWR = /\/assets\/(i|sfx)\//;
const CATALOG = /\/assets\/catalog\.json$/;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (!key.endsWith(VERSION)) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

const putSafe = (cache, req, res) => {
  if (res.ok) cache.put(req, res.clone()).catch(() => {});
};

const cacheFirst = async (req) => {
  const cache = await caches.open(IMMUTABLE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  putSafe(cache, req, res);
  return res;
};

const staleWhileRevalidate = async (req, event) => {
  const cache = await caches.open(MUTABLE);
  const hit = await cache.match(req);
  const refresh = fetch(req).then((res) => { putSafe(cache, req, res); return res; });
  if (hit) { event.waitUntil(refresh.catch(() => {})); return hit; }
  return refresh;
};

const networkFirst = async (req) => {
  const cache = await caches.open(MUTABLE);
  try {
    const res = await fetch(req);
    putSafe(cache, req, res);
    return res;
  } catch (err) {
    const hit = await cache.match(req);
    if (hit) return hit;
    throw err;
  }
};

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;
  if (request.headers.has('range')) return;
  if (HASHED.test(url.pathname)) e.respondWith(cacheFirst(request));
  else if (SWR.test(url.pathname)) e.respondWith(staleWhileRevalidate(request, e));
  else if (CATALOG.test(url.pathname)) e.respondWith(networkFirst(request));
  else if (request.mode === 'navigate') e.respondWith(networkFirst(request));
});
