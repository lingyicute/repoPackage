// .skm —— 浏览器直接消费的网格格式。
//
//   'SKM1' | u32 headerLength | header JSON（补空格到 4 字节对齐） | 数据区
//
// header: { count, indexCount, index32, bbox:[minXYZ,maxXYZ], uv:'f16'|'f32'|null, uv1:bool, skinned:bool, at:{各段偏移} }
// 数据区每一段都 4 字节对齐，加载端直接用 TypedArray 视图，不拷贝：
//   position f32×3 | normal i8×4(归一化, w=0) | uv f16×2 或 f32×2 | uv1 f16×2
//   bone u8×4（已经是 animpack 骨骼下标，count 号槽是单位矩阵） | weight u8×4(归一化) | index u16 或 u32
//
// 骨骼下标在构建期就重映射到了动画骨架，所以运行时所有蒙皮部件可以共用同一张骨骼纹理。

const f32buf = new Float32Array(1);
const u32buf = new Uint32Array(f32buf.buffer);
function toHalf(v) {
  f32buf[0] = v;
  const x = u32buf[0];
  const sign = (x >>> 16) & 0x8000;
  let exp = ((x >>> 23) & 0xff) - 127 + 15;
  let mant = x & 0x7fffff;
  if (exp >= 31) return sign | 0x7bff;                 // 溢出夹到最大有限值
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant = (mant | 0x800000) >> (1 - exp);
    return sign | ((mant + 0x1000) >> 13);
  }
  const h = sign | (exp << 10) | (mant >> 13);
  return h + ((mant >> 12) & 1);                        // 四舍五入
}

function computeNormals(pos, idx) {
  const n = new Float32Array(pos.length);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const e1x = pos[b] - pos[a], e1y = pos[b + 1] - pos[a + 1], e1z = pos[b + 2] - pos[a + 2];
    const e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
    const fx = e1y * e2z - e1z * e2y, fy = e1z * e2x - e1x * e2z, fz = e1x * e2y - e1y * e2x;
    n[a] += fx; n[a + 1] += fy; n[a + 2] += fz;
    n[b] += fx; n[b + 1] += fy; n[b + 2] += fz;
    n[c] += fx; n[c + 1] += fy; n[c + 2] += fz;
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
  }
  return n;
}

export function writeSkm(m) {
  const count = m.positions.length / 3;
  const index32 = count > 65535;
  const normals = m.normals ?? computeNormals(m.positions, m.indices);
  const skinned = !!m.boneSlots;
  const uvMode = m.uv0 ? (m.uvHalf ? 'f16' : 'f32') : null;

  const bbox = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      bbox[k] = Math.min(bbox[k], m.positions[i + k]);
      bbox[k + 3] = Math.max(bbox[k + 3], m.positions[i + k]);
    }
  }

  const sections = [];
  const at = {};
  let size = 0;
  const add = (name, bytes) => {
    at[name] = size;
    sections.push(bytes);
    size += (bytes.byteLength + 3) & ~3;
  };

  add('position', new Uint8Array(m.positions.buffer, m.positions.byteOffset, m.positions.byteLength));
  const n8 = new Int8Array(count * 4);
  for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) n8[i * 4 + k] = Math.round(Math.max(-1, Math.min(1, normals[i * 3 + k])) * 127);
  add('normal', new Uint8Array(n8.buffer));
  const half = (arr) => { const h = new Uint16Array(arr.length); for (let i = 0; i < arr.length; i++) h[i] = toHalf(arr[i]); return new Uint8Array(h.buffer); };
  if (uvMode) add('uv', uvMode === 'f16' ? half(m.uv0) : new Uint8Array(m.uv0.buffer, m.uv0.byteOffset, m.uv0.byteLength));
  if (m.uv1) add('uv1', half(m.uv1));
  if (skinned) {
    add('bone', m.boneSlots);
    const w = new Uint8Array(m.boneWeights.length);
    for (let i = 0; i < w.length; i++) w[i] = Math.round(m.boneWeights[i] * 255);
    add('weight', w);
  }
  const idx = index32 ? m.indices : Uint16Array.from(m.indices);
  add('index', new Uint8Array(idx.buffer, idx.byteOffset, idx.byteLength));

  const header = Buffer.from(JSON.stringify({
    count, indexCount: m.indices.length, index32, bbox: bbox.map((v) => +v.toFixed(5)),
    uv: uvMode, uv1: !!m.uv1, skinned, at,
  }));
  const headerLen = (header.length + 3) & ~3;
  const out = Buffer.alloc(8 + headerLen + size, 0x20);
  out.write('SKM1', 0, 'ascii');
  out.writeUInt32LE(headerLen, 4);
  header.copy(out, 8);
  out.fill(0, 8 + headerLen);
  const names = Object.keys(at);
  sections.forEach((s, i) => out.set(s, 8 + headerLen + at[names[i]]));
  return out;
}
