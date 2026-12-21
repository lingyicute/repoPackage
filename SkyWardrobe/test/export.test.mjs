import test from 'node:test';
import assert from 'node:assert/strict';

// 两张 1×1 的透明 PNG，透明像素的 RGB 不同。
const [a, b] = [
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQImWNgZGBgAAAACQACSl63BgAAAABJRU5ErkJggg==',
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQImWNgYmBgAAAADQADSUpWxgAAAABJRU5ErkJggg==',
].map((s) => new Uint8Array(Buffer.from(s, 'base64')));
const makePart = (url) => ({ material: { uniforms: {
  uTex: { value: url ? { userData: { url } } : null },
  uTint: { value: { toArray: () => [1, 1, 1] } }, uOpacity: { value: 1 },
} } });

test('导出时并行读取不同贴图，按部件顺序返回，重试时只重读失败项', async () => {
  globalThis.document = { baseURI: 'https://example.org/wardrobe/' };
  const { loadParts } = await import('../src/export/common.js');
  const requests = [];
  globalThis.fetch = (url) => new Promise((resolve) => {
    requests.push({ url, send: (status, data) => resolve(new Response(data, {
      status, headers: { 'Content-Type': 'image/png' },
    })) });
  });
  const meshes = ['a.png', 'b.png', null, 'a.png'].map(makePart);
  const first = loadParts(meshes);
  assert.equal(requests.length, 2);
  requests[1].send(503);
  requests[0].send(200, a);
  await assert.rejects(first, /503/);
  const retry = loadParts(meshes);
  assert.equal(requests.length, 3);
  assert.ok(requests[2].url.endsWith('/assets/b.png'));
  requests[2].send(200, b);
  const parts = await retry;
  assert.deepEqual(parts.map((p) => p.png), [a, b, null, a]);
  assert.equal(parts[0].png, parts[3].png);
  parts.forEach(({ mesh }, i) => assert.equal(mesh, meshes[i]));
});

test('导出不缓存缺失或不完整的骨架，重试成功后复用结果', async (t) => {
  globalThis.document = { baseURI: 'https://example.org/wardrobe/' };
  const { loadRig } = await import('../src/export/common.js');
  const info = { rig: 'a/rig.json', slots: 3 };
  const bone = { name: 'M_hip', parent: -1, ibm: Array(16).fill(0) };
  const other = { ...bone, name: 'extra' };
  const replies = [
    {}, { bones: [] }, { bones: [bone] }, { bones: [bone, { ...other, ibm: [] }] },
    { bones: [bone, bone] }, { bones: [bone, { ...other, parent: 2 }] },
    { bones: [bone, { ...other, parent: 0.5 }] },
    { bones: [{ ...bone, parent: 1 }, { ...other, parent: 0 }] },
    { bones: [bone, { ...other, parent: 0 }] },
  ];
  const attempts = replies.length;
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    assert.equal(options.cache, replies.length === attempts ? 'default' : 'reload');
    return Response.json(replies.shift());
  });
  for (let i = 0; i < attempts - 1; i++) await assert.rejects(loadRig(info));
  const bones = await loadRig(info);
  assert.deepEqual(bones, [bone, { ...other, parent: 0 }]);
  assert.equal(await loadRig(info), bones);
});

test('导出贴图解码失败后绕过旧缓存，断网后继续刷新，成功后复用', async (t) => {
  globalThis.document = { baseURI: 'https://example.org/wardrobe/' };
  const { loadParts } = await import('../src/export/common.js');
  const mesh = makePart('t/cape.12345678.webp');
  const modes = [];
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    modes.push(options?.cache ?? 'default');
    if (modes.length === 2) throw new Error('offline');
    return new Response('webp');
  });
  globalThis.createImageBitmap = async () => {
    if (modes.at(-1) !== 'reload') throw new Error('decode');
    return { width: 1, height: 1, close() {} };
  };
  globalThis.OffscreenCanvas = class {
    getContext() { return { drawImage() {} }; }
    async convertToBlob() { return new Blob(['png']); }
  };
  await assert.rejects(loadParts([mesh]), /decode/);
  await assert.rejects(loadParts([mesh]), /offline/);
  const [part, duplicate] = await loadParts([mesh, mesh]);
  assert.equal(part.png, duplicate.png);
  assert.equal((await loadParts([mesh]))[0].png, part.png);
  assert.deepEqual(modes, ['default', 'reload', 'reload']);
});

test('不缓存截断的 PNG，刷新后即使响应未标明图片类型也保留原字节', async (t) => {
  globalThis.document = { baseURI: 'https://example.org/wardrobe/' };
  const { loadParts } = await import('../src/export/common.js');
  const meshes = [makePart('t/mask.12345678.png')];
  t.mock.method(globalThis, 'fetch', async (_, { cache }) => cache === 'reload'
    ? new Response(a)
    : new Response(a.subarray(0, -1), { headers: { 'Content-Type': 'image/png' } }));
  await assert.rejects(loadParts(meshes), /PNG/);
  assert.deepEqual((await loadParts(meshes))[0].png, a);
});
