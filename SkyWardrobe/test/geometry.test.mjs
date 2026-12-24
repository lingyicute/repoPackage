import test from 'node:test';
import assert from 'node:assert/strict';
import { writeSkm } from '../tools/lib/skm.mjs';

globalThis.document = { baseURI: 'https://example.org/wardrobe/' };
const { loadGeometry } = await import('../src/assets.js');

test('两组半精度 UV 直接引用网格缓冲区，仍按浮点坐标读取', async (t) => {
  const data = writeSkm({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    indices: Uint32Array.of(0, 1, 2),
    uvHalf: true,
    uv0: Float32Array.of(0, 0, 1, 0, 0.25, 1),
    uv1: Float32Array.of(0, 0, 0, 1, 1, -0.5),
  });
  t.mock.method(globalThis, 'fetch', async () => new Response(data));
  const { attributes: { position, uv, auv1 } } = await loadGeometry('uv.skm');
  for (const attr of [uv, auv1]) {
    assert.equal(attr.count, 3);
    assert.ok(attr.isFloat16BufferAttribute);
    assert.ok(attr.array.buffer === position.array.buffer);
  }
  assert.equal(uv.getX(2), 0.25);
  assert.equal(auv1.getY(2), -0.5);
});

test('损坏的 SKM 布局和三角面不进入缓存，重试时刷新', async (t) => {
  const good = writeSkm({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    indices: Uint32Array.of(0, 1, 2),
  });
  const base = 8 + good.readUInt32LE(4);
  const header = JSON.parse(good.toString('utf8', 8, base));
  const corrupt = (change) => {
    const data = Buffer.from(good);
    const h = structuredClone(header);
    change(h, data);
    data.fill(32, 8, base);
    data.write(JSON.stringify(h), 8);
    return data;
  };
  const cases = [
    corrupt((h) => { delete h.at.normal; }),
    corrupt((h) => { h.at.index = 0; }),
    corrupt((h) => { h.indexCount = 2; }),
    corrupt((h, data) => data.writeUInt16LE(h.count, base + h.at.index)),
  ];
  let bad;
  t.mock.method(globalThis, 'fetch', async (_, { cache }) => new Response(cache === 'reload' ? good : bad));
  for (const [i, data] of cases.entries()) {
    bad = data;
    const url = `broken-${i}.skm`;
    await assert.rejects(loadGeometry(url), /SKM/);
    assert.deepEqual([...(await loadGeometry(url)).index.array], [0, 1, 2]);
  }
});

test('大网格保留 32 位索引、单精度 UV 和末顶点的蒙皮数据', async (t) => {
  const count = 65537;
  const uv0 = new Float32Array(count * 2);
  uv0.set([0.123456, 1], uv0.length - 2);
  const boneSlots = new Uint8Array(count * 4);
  boneSlots.set([2, 3, 0, 0], boneSlots.length - 4);
  const boneWeights = new Float32Array(count * 4);
  boneWeights.set([0.25, 0.75, 0, 0], boneWeights.length - 4);
  const data = writeSkm({
    positions: new Float32Array(count * 3), normals: new Float32Array(count * 3),
    indices: Uint32Array.of(0, 1, count - 1), uv0, boneSlots, boneWeights,
  });
  t.mock.method(globalThis, 'fetch', async () => new Response(data));
  const { index, attributes } = await loadGeometry('large.skm');
  assert.deepEqual(index.array, Uint32Array.of(0, 1, 65536));
  assert.equal(attributes.uv.getX(count - 1), uv0.at(-2));
  assert.deepEqual(attributes.boneIndices.array.slice(-4), Uint8Array.of(2, 3, 0, 0));
  assert.deepEqual(attributes.boneWeights.array.slice(-4), Uint8Array.of(64, 191, 0, 0));
});
