import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const scope = 'https://example.org/wardrobe/';

function worker(fetch, open) {
  const handlers = {};
  const self = { registration: { scope }, addEventListener(type, fn) { handlers[type] = fn; } };
  runInNewContext(source, { self, location: new URL(scope), URL, fetch, caches: { open } });
  return async (path, mode = 'cors', cache = 'default') => {
    const request = { method: 'GET', url: scope + path, mode, cache, headers: new Headers() };
    const tasks = [];
    let response;
    handlers.fetch({ request, respondWith(p) { response = p; }, waitUntil(p) { tasks.push(p); } });
    const res = await response;
    for (const task of tasks) await task;
    return res;
  };
}

for (const [path, mode] of [['assets/catalog.json', 'cors'], ['', 'navigate']]) {
  test(`${path || '首页'}：断网和服务端故障时使用缓存，不掩盖 404`, async () => {
    const cache = { match: async () => new Response('cached') };
    for (const status of [0, 503, 404]) {
      const request = worker(async () => {
        if (!status) throw new TypeError('offline');
        return new Response('error', { status });
      }, async () => cache);
      const res = await request(path, mode);
      assert.equal(res.status, status === 404 ? 404 : 200);
      assert.equal(await res.text(), status === 404 ? 'error' : 'cached');
    }
  });
}

test('没有缓存时保留原始错误', async () => {
  const open = async () => ({ match: async () => undefined });
  const error = new Error('offline');
  await assert.rejects(worker(async () => { throw error; }, open)('assets/catalog.json'), error);
  const res = await worker(async () => new Response(null, { status: 502 }), open)('assets/catalog.json');
  assert.equal(res.status, 502);
});

test('请求物品表不等待缓存打开，成功后写入副本', async () => {
  let ready = false, started, saved;
  const request = worker(async () => {
    started = !ready;
    return new Response('new');
  }, async () => {
    await Promise.resolve();
    ready = true;
    return { put: async (_, res) => { saved = await res.text(); } };
  });
  const res = await request('assets/catalog.json');
  assert.ok(started);
  assert.equal(await res.text(), 'new');
  assert.equal(saved, 'new');
});

test('命中图标缓存时直接存储后台响应，未命中时仍能读取响应', async () => {
  for (const hit of [true, false]) {
    const fresh = new Response('new');
    let saved;
    const request = worker(async () => fresh, async () => ({
      match: async () => hit ? new Response('cached') : undefined,
      put: async (_, res) => { saved = res; await res.text(); },
    }));
    const res = await request('assets/i/icon.webp');
    assert.equal(saved === fresh, hit);
    assert.equal(await res.text(), hit ? 'cached' : 'new');
  }
});

test('静态资源不缓存 HTML 回退页和空响应，旧的错误副本也不能挡住恢复后的资源', async () => {
  for (const path of ['assets/m/body.12345678.skm', 'app/main.js', 'assets/i/icon.webp', 'assets/catalog.json']) {
    const html = () => new Response('<html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    let saved;
    const cache = { match: async () => saved?.clone(), put: async (_, res) => { saved = res; } };
    let next = html();
    const request = worker(async () => next, async () => cache);
    await request(path);
    assert.equal(saved, undefined, path);
    next = new Response(null, { status: 204 });
    await request(path);
    assert.equal(saved, undefined, path);
    saved = html();
    next = new Response('valid');
    assert.equal(await (await request(path)).text(), 'valid', path);
    assert.equal(await saved.text(), 'valid', path);
  }
});

test('首页仍缓存 HTML，图标后台刷新不以 HTML 覆盖已有图片', async () => {
  let saved;
  const request = worker(async () => new Response('page', { headers: { 'Content-Type': 'text/html' } }),
    async () => ({ match: async () => saved?.clone(), put: async (_, res) => { saved = res; } }));
  await request('', 'navigate');
  assert.equal(await saved.text(), 'page');
  saved = new Response('icon');
  await request('assets/i/icon.webp');
  assert.equal(await saved.text(), 'icon');
});

test('哈希资源跳过明确为空的 200 响应，保留没有长度头的正常响应', async () => {
  const empty = () => new Response(null, { headers: { 'Content-Length': '0' } });
  let saved;
  const cache = { match: async () => saved?.clone(), put: async (_, res) => { saved = res; } };
  const path = 'assets/a/poses.12345678.bin';
  await worker(async () => empty(), async () => cache)(path);
  assert.equal(saved, undefined);
  saved = empty();
  const request = worker(async () => new Response('poses'), async () => cache);
  assert.equal(await (await request(path)).text(), 'poses');
  assert.equal(await saved.text(), 'poses');
});

test('物品表收到首页或空响应时回落到有效缓存，没有缓存时保留原响应', async () => {
  for (const response of [
    new Response('<html>', { headers: { 'Content-Type': 'text/html' } }),
    new Response(null, { status: 204 }),
    new Response('', { headers: { 'Content-Length': '0' } }),
  ]) {
    let saved = new Response('{"slots":[]}');
    const request = worker(async () => response, async () => ({ match: async () => saved }));
    assert.equal(await request('assets/catalog.json'), saved);
    saved = undefined;
    assert.equal(await request('assets/catalog.json'), response);
  }
});

test('直接打开资源地址时也不能把 HTML 回退页当作资源缓存', async () => {
  for (const path of ['assets/catalog.json', 'assets/i/icon.webp', 'app/main.js', 'assets/m/body.12345678.skm']) {
    let saved;
    const request = worker(async () => new Response('page', { headers: { 'Content-Type': 'text/html' } }),
      async () => ({ match: async () => saved?.clone(), put: async (_, res) => { saved = res; } }));
    await request(path, 'navigate');
    assert.equal(saved, undefined, path);
    saved = new Response('valid');
    assert.equal(await (await request(path, 'navigate')).text(), 'valid', path);
    assert.equal(await saved.text(), 'valid', path);
  }
});

test('显式刷新哈希资源时绕过旧副本，成功后更新缓存', async () => {
  const path = 'assets/a/rig.12345678.json';
  let saved = new Response('old'), calls = 0;
  const request = worker(async () => { calls++; return new Response('new'); }, async () => ({
    match: async () => saved.clone(), put: async (_, res) => { saved = res; },
  }));
  assert.equal(await (await request(path)).text(), 'old');
  assert.equal(await (await request(path, 'cors', 'reload')).text(), 'new');
  assert.equal(await (await request(path)).text(), 'new');
  assert.equal(calls, 1);
});
