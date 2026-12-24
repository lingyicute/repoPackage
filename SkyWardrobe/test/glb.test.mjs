import test from 'node:test';
import assert from 'node:assert/strict';
import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three';

globalThis.document = {
  baseURI: 'https://example.org/wardrobe/', body: { append() {} },
  createElement: () => ({ click() {}, remove() {} }),
};
const { exportGLB } = await import('../src/export/glb.js');

async function skin(t, weights, position = new Vector3()) {
  const bones = ['M_hip', 'M_head'].map((name) => ({ name, parent: -1, ibm: new Matrix4().elements }));
  t.mock.method(globalThis, 'fetch', async () => Response.json({ bones }));
  let blob;
  t.mock.method(URL, 'createObjectURL', (data) => { blob = data; return 'blob:test'; });
  t.mock.method(globalThis, 'setTimeout', () => {});
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0), 3));
  if (weights) {
    geo.setAttribute('boneIndices', new BufferAttribute(Uint8Array.of(1, 0, 1, 0, 0, 1, 2, 255, 255, 0, 0, 0), 4));
    geo.setAttribute('boneWeights', new BufferAttribute(weights, 4, true));
  }
  geo.setIndex([0, 1, 2]);
  const material = { uniforms: {
    uTex: { value: null }, uTint: { value: new Vector3(1, 1, 1) }, uOpacity: { value: 1 },
  } };
  const original = geo.attributes.position.array.slice();
  const mesh = { geometry: geo, material, position };
  await exportGLB({ meshes: [mesh], animInfo: { rig: 'rig.json' } });
  assert.deepEqual(geo.attributes.position.array, original);
  const buf = await blob.arrayBuffer();
  const len = new DataView(buf).getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, len)));
  const attrs = json.meshes[0].primitives[0].attributes;
  return (name) => {
    const a = json.accessors[attrs[name]], view = json.bufferViews[a.bufferView];
    const Type = { 5121: Uint8Array, 5123: Uint16Array, 5126: Float32Array }[a.componentType];
    const length = a.count * (a.type === 'VEC3' ? 3 : 4);
    assert.equal(view.byteLength, length * Type.BYTES_PER_ELEMENT);
    return { ...a, data: [...new Type(buf, 28 + len + view.byteOffset, length)] };
  };
}

test('GLB 以字节写入局部关节下标，合并重复关节，无权重顶点挂到腰', async (t) => {
  const read = await skin(t, Uint8Array.of(80, 100, 75, 0, 255, 0, 0, 0, 0, 0, 0, 0));
  const joints = read('JOINTS_0');
  assert.equal(joints.componentType, 5121);
  assert.ok(!joints.normalized);
  assert.deepEqual(joints.data, [0, 1, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0]);
});

test('GLB 合并后的权重用归一化字节保存，不改写原网格', async (t) => {
  const source = Uint8Array.of(80, 100, 75, 0, 128, 127, 0, 0, 0, 0, 0, 0);
  const before = source.slice();
  const read = await skin(t, source);
  const weights = read('WEIGHTS_0');
  assert.equal(weights.componentType, 5121);
  assert.equal(weights.normalized, true);
  assert.deepEqual(weights.data, [155, 100, 0, 0, 128, 127, 0, 0, 255, 0, 0, 0]);
  assert.deepEqual(source, before);
});

test('GLB 去掉单位矩阵槽后权重和不足 255 时保留浮点精度', async (t) => {
  const read = await skin(t, Uint8Array.of(128, 127, 0, 0, 1, 1, 253, 0, 0, 0, 0, 0));
  const weights = read('WEIGHTS_0');
  assert.equal(weights.componentType, 5126);
  assert.ok(!weights.normalized);
  assert.deepEqual(weights.data, [Math.fround(128 / 255), Math.fround(127 / 255), 0, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0]);
});

test('GLB 的蒙皮和静态部件仅在导出时应用穿戴偏移，边界与顶点一致', async (t) => {
  for (const weights of [new Uint8Array(12), undefined]) {
    for (const offset of [new Vector3(), new Vector3(2, -3, 0.5)]) {
      const read = await skin(t, weights, offset);
      const { x, y, z } = offset;
      const pos = read('POSITION');
      assert.deepEqual(pos.data, [x, y, z, x + 1, y, z, x, y + 1, z]);
      assert.deepEqual(pos.min, [x, y, z]);
      assert.deepEqual(pos.max, [x + 1, y + 1, z]);
    }
  }
});

test('GLB 忽略越界骨槽，剩余权重归一化，全部越界时挂到腰', async (t) => {
  const read = await skin(t, Uint8Array.of(255, 0, 0, 0, 0, 40, 0, 215, 255, 0, 0, 0));
  assert.deepEqual(read('WEIGHTS_0').data, [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  assert.deepEqual(read('JOINTS_0').data, [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0]);
});

test('胯部权重和附加子骨归下半身，腰不带权重', async () => {
  const { buildSkeleton } = await import('../src/export/skeleton.js');
  const rig = ['M_hip', 'M_hipAUX'].map((name, i) => ({ name, parent: i - 1, ibm: new Matrix4().elements }));
  const { bones, slotToBone } = buildSkeleton(rig);
  assert.equal(bones[slotToBone[0]].name, '下半身');
  assert.equal(bones[bones[slotToBone[1]].parent].name, '下半身');
});
