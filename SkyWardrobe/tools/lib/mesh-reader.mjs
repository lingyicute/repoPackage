// 光遇 .mesh (version 0x20) 读取器，只在构建期使用。
// 数据集里的 1029 个文件全是 0x20，所以旧版本（0x17 ~ 0x1E）的解析器已经删掉了。

const _f32View = new DataView(new ArrayBuffer(4));

export function halfToFloat(h) {
  const sign = (h >> 15) & 1;
  let exp = (h >> 10) & 0x1f;
  let mant = h & 0x3ff;
  if (exp === 0) {
    if (mant === 0) return sign ? -0 : 0;
    while ((mant & 0x400) === 0) { mant <<= 1; exp--; }
    exp++; mant &= 0x3ff;
  } else if (exp === 31) {
    return mant ? NaN : (sign ? -Infinity : Infinity);
  }
  const bits = (sign << 31) | ((exp + 112) << 23) | (mant << 13);
  _f32View.setUint32(0, bits >>> 0);
  return _f32View.getFloat32(0);
}

/** LZ4 block 解压。expected 是解压后的精确长度；遇到越界数据直接截断返回。 */
export function lz4Decompress(src, expected) {
  const out = new Uint8Array(expected > 0 ? expected : src.length * 4);
  let o = 0, i = 0;
  const n = src.length;
  while (i < n) {
    const token = src[i++];
    let lit = token >> 4;
    if (lit === 15) { let s; do { s = src[i++]; lit += s; } while (s === 255 && i < n); }
    if (i + lit > n || o + lit > out.length) break;
    out.set(src.subarray(i, i + lit), o);
    i += lit; o += lit;
    if (i + 2 > n) break;
    const offset = src[i] | (src[i + 1] << 8); i += 2;
    if (offset === 0 || offset > o) break;
    let len = (token & 15) + 4;
    if ((token & 15) === 15) { let s; do { s = src[i++]; len += s; } while (s === 255 && i < n); }
    if (o + len > out.length) break;
    for (let k = 0, from = o - offset; k < len; k++) out[o + k] = out[from + k];
    o += len;
  }
  return out.subarray(0, o);
}

// 部分带标记表的斗篷头部有变长记录，标准偏移处不是载荷。
// 扫一遍头部，找 [1, compressedSize, rawSize] 且解压长度正好等于 rawSize 的位置。
function findPayload(raw, dv, from) {
  const end = Math.min(raw.length - 12, from + 0x2000);
  for (let pos = from; pos < end; pos++) {
    if (dv.getInt32(pos, true) !== 1) continue;
    const cs = dv.getInt32(pos + 4, true), us = dv.getInt32(pos + 8, true);
    if (cs <= 0 || us <= 0 || pos + 12 + cs > raw.length || us > 4 << 20) continue;
    if (lz4Decompress(raw.subarray(pos + 12, pos + 12 + cs), us).length === us) return pos;
  }
  return -1;
}

/**
 * 解析一个 .mesh 文件。
 * boneIndices 是文件内嵌骨架里的下标（已 -1），权重为 0 的槽位下标是 0。
 */
export function readMesh(buffer) {
  const raw = new Uint8Array(buffer.buffer ?? buffer, buffer.byteOffset ?? 0, buffer.byteLength);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const version = dv.getInt32(0, true);
  if (version !== 0x20) throw new Error('不支持的 mesh 版本 0x' + version.toString(16));

  const animated = dv.getUint8(0x48) !== 0;
  let at = 0x4e;
  let compressed = dv.getInt32(at, true), cs = dv.getInt32(at + 4, true), us = dv.getInt32(at + 8, true);
  if (cs <= 0 || us <= 0 || at + 12 + cs > raw.length) {
    at = findPayload(raw, dv, at);
    if (at < 0) throw new Error('找不到压缩载荷');
    compressed = dv.getInt32(at, true); cs = dv.getInt32(at + 4, true); us = dv.getInt32(at + 8, true);
  }
  const packed = raw.subarray(at + 12, at + 12 + cs);
  const u8 = compressed ? lz4Decompress(packed, us) : packed;
  // 压缩载荷之后是没压缩的内嵌骨架
  const skeletonRaw = raw.subarray(at + 12 + cs);

  const d = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let p = 4;
  const f32 = () => { const v = d.getFloat32(p, true); p += 4; return v; };
  const u32 = () => { const v = d.getUint32(p, true); p += 4; return v; };
  p += 12 * 2;                                   // aabb A/B
  const aabbMin = [f32(), f32(), f32()];          // aabb2 —— 量化顶点的包围盒
  const aabbMax = [f32(), f32(), f32()];
  const quantMin = [], quantMax = [];
  for (let i = 0; i < 8; i++) quantMin.push(f32());
  for (let i = 0; i < 8; i++) quantMax.push(f32());
  const vertCount = u32();
  const indexCount = u32();
  const idx32 = u32() !== 0;
  const numPoints = u32(), prop11 = u32(), prop12 = u32(), prop13 = u32(), prop14 = u32();
  const hasNormals = d.getUint8(p) !== 0; p += 1;
  const hasInfo2 = d.getUint8(p) !== 0; p += 1;
  p += 1;
  const quantPos = u32() > 0, quantUv = u32() > 0;
  p += 4 + 0x10;

  const faces = Math.floor(indexCount / 3);
  const idxSize = idx32 ? 4 : 2;
  const positions = new Float32Array(vertCount * 3);
  let uv0 = null, uv1 = null, normals = null;

  if (!quantPos) {
    for (let i = 0; i < vertCount; i++) {
      for (let k = 0; k < 3; k++) positions[i * 3 + k] = d.getFloat32(p + i * 16 + k * 4, true);
    }
    p += vertCount * 16;
  }
  if (hasNormals) {
    normals = new Float32Array(vertCount * 3);
    for (let i = 0; i < vertCount; i++) {
      const x = (u8[p + i * 4] << 24 >> 24) / 127;
      const y = (u8[p + i * 4 + 1] << 24 >> 24) / 127;
      const z = (u8[p + i * 4 + 2] << 24 >> 24) / 127;
      const len = Math.hypot(x, y, z) || 1;
      normals[i * 3] = x / len; normals[i * 3 + 1] = y / len; normals[i * 3 + 2] = z / len;
    }
    p += vertCount * 4;
  }
  if (!quantUv) {
    // 每顶点 4 套 half UV：uv0 主贴图，uv1 光照/AO，另外两套没人用
    uv0 = new Float32Array(vertCount * 2);
    uv1 = new Float32Array(vertCount * 2);
    for (let i = 0; i < vertCount; i++) {
      const b = p + i * 16;
      uv0[i * 2] = halfToFloat(d.getUint16(b, true));
      uv0[i * 2 + 1] = halfToFloat(d.getUint16(b + 2, true));
      uv1[i * 2] = halfToFloat(d.getUint16(b + 4, true));
      uv1[i * 2 + 1] = halfToFloat(d.getUint16(b + 6, true));
    }
    p += vertCount * 16;
  }
  let boneIndices = null, boneWeights = null;
  if (animated) {
    // 每顶点 8 字节：4×骨骼下标(+1 存储，0=空槽) + 4×权重(u8)
    boneIndices = new Uint8Array(vertCount * 4);
    boneWeights = new Float32Array(vertCount * 4);
    for (let i = 0; i < vertCount; i++) {
      for (let j = 0; j < 4; j++) {
        const bi = u8[p + i * 8 + j], wi = u8[p + i * 8 + 4 + j];
        if (bi > 0 && wi > 0) { boneIndices[i * 4 + j] = bi - 1; boneWeights[i * 4 + j] = wi / 255; }
      }
    }
    p += vertCount * 8;
  }
  const indices = new Uint32Array(faces * 3);
  for (let i = 0; i < faces * 3; i++) {
    indices[i] = idx32 ? d.getUint32(p + i * 4, true) : d.getUint16(p + i * 2, true);
  }
  p += faces * 3 * idxSize;
  if (hasInfo2) p += indexCount * idxSize;
  if (numPoints > 0) p += vertCount * idxSize;
  if (prop11 > 0) p += vertCount * idxSize;
  if (prop12 > 0) p += prop12 * idxSize;
  if (prop13 > 0) p += prop13 * 4;
  if (prop14 > 0) p += prop14 * (idx32 ? 8 : 4);
  p += faces * 4;

  if (quantPos) {
    const [ax, ay, az] = aabbMin;
    const sx = aabbMax[0] - ax, sy = aabbMax[1] - ay, sz = aabbMax[2] - az;
    for (let i = 0; i < vertCount; i++) {
      const v = d.getUint32(p + i * 4, true);
      positions[i * 3] = ax + (((v >>> 20) & 0x3ff) / 1023) * sx;
      positions[i * 3 + 1] = ay + (((v >>> 10) & 0x3ff) / 1023) * sy;
      positions[i * 3 + 2] = az + ((v & 0x3ff) / 1023) * sz;
    }
    p += vertCount * 5; // 4 字节位置 + 1 字节附加数据
  }
  if (quantUv) {
    const u0 = quantMin[0], v0 = quantMin[1];
    const su = quantMax[0] - u0, sv = quantMax[1] - v0;
    uv0 = new Float32Array(vertCount * 2);
    for (let i = 0; i < vertCount; i++) {
      const o = p + i * 4;
      uv0[i * 2] = u0 + (((u8[o] << 8) | u8[o + 2]) / 65535) * su;
      uv0[i * 2 + 1] = v0 + (((u8[o + 1] << 8) | u8[o + 3]) / 65535) * sv;
    }
  }

  return {
    positions, normals, uv0, uv1, uvHalf: !quantUv, indices, animated,
    boneNames: animated ? readSkeletonNames(skeletonRaw) : null,
    boneIndices, boneWeights,
  };
}

function readSkeletonNames(raw) {
  if (raw.length < 85) return null;
  const d = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const count = d.getUint32(4 + 64, true);
  if (count <= 0 || count > 4096) return null;
  let p = 4 + 64 + 4 + 13;
  const names = [];
  for (let i = 0; i < count; i++) {
    let end = p;
    while (end < p + 64 && raw[end] !== 0) end++;
    names.push(String.fromCharCode(...raw.subarray(p, end)));
    p += 64 + 64 + 4; // 名字 + 4x4 矩阵 + 父索引
  }
  return names;
}
