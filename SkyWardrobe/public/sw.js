// Service Worker：让资源在第二次访问时直接从本地缓存读。
//
//   assets/ 下带内容哈希的文件（网格、贴图、动画、骨架）和 app/ 下的打包产物：永不变化，cache-first
//   图标、音效：可能被更新，stale-while-revalidate（先用缓存，后台刷新）
//   catalog.json、index.html：network-first，离线时回落到缓存。
//     catalog 里写着带哈希的资源文件名，不能比 index.html 旧，否则发布新版后旧文件已被删除，会 404
//   带 Range 的请求（<audio> 会发）不拦截：Cache API 存不了 206，Safari 也不接受 SW 回的整包 200
const VERSION = 2;
const IMMUTABLE = `sky-immutable-v${VERSION}`;
const MUTABLE = `sky-mutable-v${VERSION}`;
// 相对于注册目录匹配，避免部署在 /app/ 下时整个站点都命中永久缓存。
const SCOPE = new URL(self.registration.scope).pathname;
const HASHED = /^(assets\/(m|t|a)\/[^/]+\.[0-9a-f]{8}\.\w+|app\/.+)$/;
const SWR = /^assets\/(i|sfx)\//;
const CATALOG = /^assets\/catalog\.json$/;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys().catch(() => []);
    for (const key of keys) {
      // CacheStorage 由同源站点共享，只清理衣橱自己的旧版本。
      const match = /^sky-(?:immutable|mutable)-v(\d+)$/.exec(key);
      if (match && Number(match[1]) < VERSION) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

// 浏览器禁用存储或缓存损坏时，仍可直接走网络。
const openSafe = (name) => caches.open(name).catch(() => null);
// 静态托管有时会用 200 首页代替缺失资源。读写都要检查，避免旧副本一直挡住真实文件。
// 直接打开资源地址也是 navigate，只有页面路由允许缓存 HTML。
const cacheable = (res, allowHtml = false) => res?.status === 200 && res.body !== null &&
  res.headers.get('content-length') !== '0' &&
  (allowHtml || !/^text\/html(?:\s*;|$)/i.test(res.headers.get('content-type')));
const matchSafe = async (cache, req, allowHtml = false) => {
  const hit = await cache?.match(req).catch(() => null);
  return cacheable(hit, allowHtml) ? hit : null;
};
const putSafe = (cache, event, res) => {
  // 响应可以立即交给页面，但写入完成前不能让浏览器终止 Worker。
  if (cache && cacheable(res)) event.waitUntil(cache.put(event.request, res.clone()).catch(() => {}));
};

const cacheFirst = async (event) => {
  const req = event.request;
  const cache = await openSafe(IMMUTABLE);
  if (req.cache !== 'reload') {
    const hit = await matchSafe(cache, req);
    if (hit) return hit;
  }
  const res = await fetch(req);
  putSafe(cache, event, res);
  return res;
};

const staleWhileRevalidate = async (event) => {
  const req = event.request;
  const cache = await openSafe(MUTABLE);
  const hit = await matchSafe(cache, req);
  if (hit) {
    // 页面读取的是旧副本，后台响应只有缓存一个消费者。
    event.waitUntil(fetch(req).then((res) => {
      if (cacheable(res)) return cache.put(req, res);
    }).catch(() => {}));
    return hit;
  }
  const res = await fetch(req);
  putSafe(cache, event, res);
  return res;
};

const networkFirst = async (event, allowHtml = false) => {
  const req = event.request;
  const opening = openSafe(MUTABLE);
  let res;
  try {
    res = await fetch(req);
  } catch (err) {
    const hit = await matchSafe(await opening, req, allowHtml);
    if (hit) return hit;
    throw err;
  }
  if (cacheable(res, allowHtml)) {
    const copy = res.clone();
    event.waitUntil(opening.then((cache) => cache?.put(req, copy)).catch(() => {}));
  } else if (res.ok || res.status >= 500) {
    // 物品表收到 HTML 回退页或空响应时也用旧副本，不掩盖 404。
    return (await matchSafe(await opening, req, allowHtml)) ?? res;
  }
  return res;
};

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== location.origin || !url.pathname.startsWith(SCOPE)) return;
  if (request.headers.has('range')) return;
  const path = url.pathname.slice(SCOPE.length);
  if (HASHED.test(path)) e.respondWith(cacheFirst(e));
  else if (SWR.test(path)) e.respondWith(staleWhileRevalidate(e));
  else if (CATALOG.test(path)) e.respondWith(networkFirst(e));
  else if (request.mode === 'navigate') e.respondWith(networkFirst(e, true));
});
