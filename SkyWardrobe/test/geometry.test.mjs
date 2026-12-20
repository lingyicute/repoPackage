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
