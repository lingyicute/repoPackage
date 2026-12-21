import test from 'node:test';
import assert from 'node:assert/strict';
import { BufferAttribute, BufferGeometry, Vector3 } from 'three';

globalThis.document = {
  baseURI: 'https://example.org/wardrobe/', body: { append() {} },
  createElement: () => ({ click() {}, remove() {} }),
};
const { exportOBJ } = await import('../src/export/obj.js');

test('OBJ 坐标保留六位舍入，去除尾零和负零，不截断指数', async (t) => {
  let blob;
  t.mock.method(URL, 'createObjectURL', (data) => { blob = data; return 'blob:test'; });
  t.mock.method(globalThis, 'setTimeout', () => {});
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(Float32Array.of(
    0.000001, 15, -150, 3.75, -75, 1, 30, 1.5, -2,
  ), 3));
  geometry.setAttribute('uv', new BufferAttribute(Float32Array.of(0, 1, 0.5, 0, 1.23e30, 0.125), 2));
  geometry.setIndex([0, 1, 2]);
  const material = { uniforms: {
    uTex: { value: null }, uTint: { value: new Vector3(1, 1, 1) }, uOpacity: { value: 1 },
  } };
  await exportOBJ({ meshes: [{ geometry, material, position: new Vector3() }] });
  const zip = Buffer.from(await blob.arrayBuffer());
  const start = 30 + zip.readUInt16LE(26) + zip.readUInt16LE(28);
  const obj = zip.toString('utf8', start, start + zip.readUInt32LE(18));
  assert.deepEqual(obj.trim().split('\n').slice(4), [
    'v 0 1 10', 'v -0.25 -5 -0.066667', 'v -2 0.1 0.133333',
    'vt 0 0', 'vt 0.5 1', `vt ${Math.fround(1.23e30)} 0.875`, 'f 1/1 2/2 3/3',
  ]);
});
