import test from 'node:test';
import assert from 'node:assert/strict';
import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three';

globalThis.document = {
  baseURI: 'https://example.org/wardrobe/', body: { append() {} },
  createElement: () => ({ click() {}, remove() {} }),
};
const { exportPMX } = await import('../src/export/pmx.js');

async function model(t, counts, vertex = [0, 0, 0]) {
  // 24 个基础骨骼（含 IK）加 104 个附加骨骼，最大下标为 127。
  const bones = Array.from({ length: 104 }, (_, i) => ({ name: `extra${i}`, parent: -1, ibm: new Matrix4().elements }));
  t.mock.method(globalThis, 'fetch', async () => Response.json({ bones }));
  let blob;
  t.mock.method(URL, 'createObjectURL', (data) => { blob = data; return 'blob:test'; });
  t.mock.method(globalThis, 'setTimeout', () => {});
  const meshes = counts.map((count) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
    geometry.getAttribute('position').array.set(vertex);
    geometry.setIndex([0, 1, count - 1]);
    if (count === 3) {
      geometry.setAttribute('boneIndices', new BufferAttribute(Uint8Array.of(103, 103, 103, 103, 255, 102, 103, 104, 255, 255, 255, 255), 4));
      geometry.setAttribute('boneWeights', new BufferAttribute(new Uint8Array(12).fill(255), 4, true));
    }
    const material = { uniforms: {
      uTex: { value: null }, uTint: { value: new Vector3(1, 1, 1) }, uOpacity: { value: 1 },
    } };
    return { geometry, material, position: new Vector3() };
  });
  await exportPMX({ meshes, animInfo: { rig: 'rig.json' } });
  // ZIP 首项是未压缩的 model.pmx。
  const zip = Buffer.from(await blob.arrayBuffer());
  const start = 30 + zip.readUInt16LE(26) + zip.readUInt16LE(28);
  const data = zip.subarray(start, start + zip.readUInt32LE(18));
  assert.equal(data.toString('ascii', 0, 4), 'PMX ');
  let p = 17;
  for (let i = 0; i < 4; i++) p += 4 + data.readUInt32LE(p);
  const vertices = data.readUInt32LE(p);
  return { data, vertices, first: p + 4 };
}

for (const [total, width] of [[65536, 2], [65537, 4]]) {
  test(`PMX 按整套 ${total} 个顶点选择面索引宽度，保留第二件的偏移`, async (t) => {
    const { data, vertices, first } = await model(t, [total - 3, 3]);
    assert.equal(vertices, total);
    assert.equal(data[11], width);
    const faces = first + vertices * (53 + 4 * data[14]); // BDEF4
    assert.equal(data.readUInt32LE(faces), 6);
    const indices = Array.from({ length: 6 }, (_, i) => data.readUIntLE(faces + 4 + i * width, width));
    assert.deepEqual(indices, [0, total - 4, 1, total - 3, total - 1, total - 2]);
  });
}

test('PMX 单字节骨骼索引保留最大下标、空父骨、IK 和显示帧', async (t) => {
  const { data, first } = await model(t, [3]);
  assert.equal(data[14], 1);
  assert.equal(data.readInt8(first + 33), 127);
  let p = first + 3 * 57 + 4 + 3 * data[11];
  const int = () => { p += 4; return data.readInt32LE(p - 4); };
  const text = () => { const size = int(); p += size; return data.toString('utf16le', p - size, p); };
  assert.equal(int(), 0); // 贴图
  assert.equal(int(), 1); // 材质
  text(); text(); p += 76; text();
  assert.equal(int(), 3);
  assert.equal(int(), 128);
  let ik = 0;
  for (let i = 0; i < 128; i++) {
    text(); text(); p += 12;
    const parent = data.readInt8(p++);
    if (!i || i >= 22) assert.equal(parent, -1); // 足 IK 不随腰胯移动
    p += 4;
    const flags = data.readUInt16LE(p);
    p += 2 + 12;
    if (flags & 0x20) {
      ik++;
      assert.equal(data[p++], i === 22 ? 16 : 20);
      p += 8;
      assert.equal(int(), 2);
      for (let j = 0; j < 2; j++) {
        assert.equal(data[p++], (i === 22 ? 15 : 19) - j);
        if (data[p++]) p += 24;
      }
    }
  }
  assert.equal(ik, 2);
  assert.equal(int(), 0); // 变形
  assert.equal(int(), 3); // 显示帧
  const frame = () => {
    const name = text(); text();
    const special = data[p++];
    const members = Array.from({ length: int() }, () => {
      assert.equal(data[p++], 0);
      return data[p++];
    });
    return [name, special, members];
  };
  assert.deepEqual(frame(), ['Root', 1, [0]]);
  assert.deepEqual(frame(), ['表情', 1, []]);
  assert.deepEqual(frame(), ['Default', 0, Array.from({ length: 127 }, (_, i) => i + 1)]);
  assert.equal(p + 8, data.length);
});

test('PMX 忽略越界骨槽，剩余权重归一化，全部越界时挂到腰', async (t) => {
  const { data, first } = await model(t, [3]);
  const vertex = (i) => {
    const p = first + i * 57 + 33;
    return [...data.subarray(p, p + 4), ...Array.from({ length: 4 }, (_, k) => data.readFloatLE(p + 4 + k * 4))];
  };
  assert.deepEqual(vertex(0), [127, 0, 0, 0, 1, 0, 0, 0]);
  assert.deepEqual(vertex(1), [126, 127, 0, 0, 0.5, 0.5, 0, 0]);
  assert.deepEqual(vertex(2), [0, 0, 0, 0, 1, 0, 0, 0]);
});

test('PMX 只镜像 x，保持左右和正面朝向', async (t) => {
  const { data, first } = await model(t, [3], [15, 30, 45]);
  assert.deepEqual([0, 4, 8].map((o) => data.readFloatLE(first + o)), [-1, 2, 3]);
});

test('PMX 材质按不透明、镂空、半透明排列，与换装先后无关', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ bones: [{ name: 'M_hip', parent: -1, ibm: new Matrix4().elements }] }));
  let blob;
  t.mock.method(URL, 'createObjectURL', (data) => { blob = data; return 'blob:test'; });
  t.mock.method(globalThis, 'setTimeout', () => {});
  // 红色分量标记部件；传入顺序模拟先穿斗篷、后换身体。
  const meshes = [[0.1, true, 0, 7], [0.2, false, 0.5, 0], [0.3, false, 0, 8], [0.4, false, 0, 2]]
    .map(([red, transparent, alphaTest, renderOrder]) => {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
      geometry.setIndex([0, 1, 2]);
      return { geometry, renderOrder, position: new Vector3(), material: { transparent, uniforms: {
        uTex: { value: null }, uTint: { value: new Vector3(red, 0, 0) }, uOpacity: { value: 1 }, uAlphaTest: { value: alphaTest },
      } } };
    });
  await exportPMX({ meshes, animInfo: { rig: 'rig.json' } });
  const zip = Buffer.from(await blob.arrayBuffer());
  const reds = [0.4, 0.3, 0.2, 0.1].map((red) => {
    const bytes = Buffer.alloc(16);
    [red, 0, 0, 1].forEach((v, i) => bytes.writeFloatLE(v, i * 4));
    return zip.indexOf(bytes);
  });
  assert.ok(reds.every((at, i) => at > 0 && (!i || at > reds[i - 1])), String(reds));
  // 漫反射 16 字节、高光 16 字节之后是环境色。
  assert.equal(zip.readFloatLE(reds[0] + 32), Math.fround(Math.fround(0.4) * 0.5));
  assert.equal(zip.readFloatLE(reds[0] + 36), 0);
});
