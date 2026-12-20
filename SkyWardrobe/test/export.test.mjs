import test from 'node:test';
import assert from 'node:assert/strict';

test('导出时并行读取不同贴图，按部件顺序返回，重试时只重读失败项', async () => {
  globalThis.document = { baseURI: 'https://example.org/wardrobe/' };
  const { loadParts } = await import('../src/export/common.js');
  const requests = [];
  globalThis.fetch = (url) => new Promise((resolve) => {
    requests.push({ url, send: (status, byte) => resolve(new Response(Uint8Array.of(byte), {
      status, headers: { 'Content-Type': 'image/png' },
    })) });
  });
  const part = (url) => ({ material: { uniforms: {
    uTex: { value: url ? { userData: { url } } : null },
    uTint: { value: { toArray: () => [1, 1, 1] } }, uOpacity: { value: 1 },
  } } });
  const meshes = ['a.png', 'b.png', null, 'a.png'].map(part);
  const first = loadParts(meshes);
  assert.equal(requests.length, 2);
  requests[1].send(503);
  requests[0].send(200, 1);
  await assert.rejects(first, /503/);
  const retry = loadParts(meshes);
  assert.equal(requests.length, 3);
  assert.ok(requests[2].url.endsWith('/assets/b.png'));
  requests[2].send(200, 2);
  const parts = await retry;
  assert.deepEqual(parts.map((p) => p.png?.[0]), [1, 2, undefined, 1]);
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
