// .animpack → 逐帧骨矩阵。构建期使用，浏览器端不再包含任何动画解码代码。
//
// 文件结构：Header(80B) → 压缩信息 → 骨骼记录(132B × N) → 动画段(基准 SQT + LZ4 压缩的 clip)
// clip = clipHeader(5/6 × u32) + SQT(40B × N) + 关键帧数据
import { lz4Decompress } from './mesh-reader.mjs';

const SQT_SIZE = 40;
const BONE_REC = 132;

function cstr(u8, off, max) {
  let end = off;
  while (end < off + max && u8[end] !== 0) end++;
  return String.fromCharCode(...u8.subarray(off, end));
}

function readSqt(d, o) {
  const f = (k) => d.getFloat32(o + k * 4, true);
  return { s: [f(0), f(1), f(2)], r: [f(3), f(4), f(5), f(6)], t: [f(7), f(8), f(9)] };
}

/** 返回 { bones, base, frames, frameCount, animated } */
export function parseAnimPack(u8) {
  const d = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const version = d.getInt32(0, true);
  const boneCount = d.getInt32(0x44, true);
  const boneDefs = d.getInt32(0x48, true);
  const refSqt = d.getInt32(0x4c, true);
  const compression = version >= 10 ? u8[0x50] : 0;
  const boneStart = version >= 10 ? 0x55 : 0x50;

  const bones = [];
  for (let i = 0; i < boneCount; i++) {
    const b = boneStart + i * BONE_REC;
    const ibm = new Float32Array(16);
    for (let j = 0; j < 16; j++) ibm[j] = d.getFloat32(b + 64 + j * 4, true);
    const parent = d.getInt32(b + 128, true);
    bones.push({ name: cstr(u8, b, 64), parent: parent > 0 ? parent - 1 : -1, ibm });
  }

  // 只取第一个动画段（文件里也只有一个）
  let off = boneStart + boneCount * BONE_REC;
  if (refSqt > 0 && boneDefs > 0) off += boneCount * SQT_SIZE;
  let clip;
  if (compression > 0) {
    const total = d.getUint32(off, true), raw = d.getUint32(off + 4, true);
    clip = lz4Decompress(u8.subarray(off + 8, off + 8 + total), raw);
  } else {
    clip = u8.slice(off);
  }
  return { version, compression, bones, ...decodeClip(clip, boneCount, version, compression) };
}

// ---- 关键帧解码 ----
const norm4 = (q) => {
  const m = Math.hypot(q[0], q[1], q[2], q[3]);
  return m > 1e-5 ? q.map((x) => x / m) : q;
};

function decodeClip(u8, bc, version, comp) {
  const d = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const headerSize = (version >= 10 ? 6 : 5) * 4;
  const base = [];
  for (let i = 0; i < bc; i++) base.push(readSqt(d, headerSize + i * SQT_SIZE));
  const empty = { base, frames: null, frameCount: 1, animated: false };

  const start = headerSize + bc * SQT_SIZE;
  const sets = d.getUint32(0, true);
  if (start >= u8.length || sets === 0) return empty;

  const vec3 = (o) => [d.getFloat32(o, true), d.getFloat32(o + 4, true), d.getFloat32(o + 8, true)];
  const quat = (o) => comp === 2
    ? [0, 2, 4, 6].map((k) => (d.getUint16(o + k, true) - 32768) / 32767)
    : [0, 4, 8, 12].map((k) => d.getFloat32(o + k, true));
  const trans16 = (o, e1, e2) => [0, 2, 4].map((k) => e1[k / 2] + (d.getUint16(o + k, true) / 65535) * e2[k / 2]);

  // 每个 set：[f1, f2, flags, (v>8: 24B) (v>=11: e1/e2) , 每骨标志 bc 字节, 主通道, 子通道×帧数]
  const readSet = (off) => {
    const f1 = d.getUint32(start + off, true), f2 = d.getUint32(start + off + 4, true);
    const flags = d.getUint32(start + off + 8, true);
    off += 12;
    let e1 = [0, 0, 0], e2 = [0, 0, 0];
    if (version > 8) off += 24;
    if (version >= 11) { e1 = vec3(start + off); e2 = vec3(start + off + 12); off += 24; }
    const flagsAt = start + off;
    off += bc;
    const i16t = comp === 2 && (flags & 1) !== 0;
    return { f1, f2, e1, e2, flagsAt, i16t, off, fc: f2 >= f1 ? f2 - f1 + 1 : 1 };
  };

  const sizes = (set) => ({ sc: 12, q: comp === 2 ? 8 : 16, t: set.i16t ? 6 : 12 });
  const countFlags = (set, mask) => {
    let n = 0;
    for (let b = 0; b < bc; b++) if (u8[set.flagsAt + b] & mask) n++;
    return n;
  };

  // 第一趟：确定帧范围
  let off = 0, minF = Infinity, maxF = -Infinity, animated = false;
  const sectionEnds = [];
  for (let s = 0; s < sets; s++) {
    if (off + 12 > u8.length - start) break;
    const set = readSet(off);
    if (set.off + bc > u8.length - start) break;
    minF = Math.min(minF, set.f1); maxF = Math.max(maxF, set.f2);
    const z = sizes(set);
    const mainSz = countFlags(set, 0x08) * z.sc + countFlags(set, 0x10) * z.q + countFlags(set, 0x20) * z.t;
    const subSz = countFlags(set, 0x01) * z.sc + countFlags(set, 0x02) * z.q + countFlags(set, 0x04) * z.t;
    if (subSz) animated = true;
    off = set.off + mainSz + set.fc * subSz;
    sectionEnds.push(off);
  }
  if (!isFinite(minF)) return empty;
  const frameCount = Math.max(1, maxF - minF + 1);

  // 第二趟：填充 [bone][frame][10]，NaN 表示这一帧没有显式值
  const data = new Float32Array(bc * frameCount * 10).fill(NaN);
  const put = (frame, bone, at, vals) => {
    if (frame < 0 || frame >= frameCount) return;
    data.set(vals, (bone * frameCount + frame) * 10 + at);
  };
  off = 0;
  for (let s = 0; s < sectionEnds.length; s++) {
    const set = readSet(off);
    const z = sizes(set);
    let p = start + set.off;
    const mainFrame = Math.max(0, set.f1 - minF);
    const flagOf = (b) => u8[set.flagsAt + b];
    const each = (mask, size, fn) => {
      for (let b = 0; b < bc; b++) if (flagOf(b) & mask) { fn(b, p); p += size; }
    };
    each(0x08, z.sc, (b, o) => put(mainFrame, b, 0, vec3(o)));
    each(0x10, z.q, (b, o) => put(mainFrame, b, 3, norm4(quat(o))));
    each(0x20, z.t, (b, o) => put(mainFrame, b, 7, set.i16t ? trans16(o, set.e1, set.e2) : vec3(o)));
    for (let f = 0; f < set.fc; f++) {
      const frame = set.f1 + f - minF;
      each(0x01, z.sc, (b, o) => put(frame, b, 0, vec3(o)));
      each(0x02, z.q, (b, o) => put(frame, b, 3, norm4(quat(o))));
      each(0x04, z.t, (b, o) => put(frame, b, 7, set.i16t ? trans16(o, set.e1, set.e2) : vec3(o)));
    }
    off = sectionEnds[s];
  }
  return { base, frames: data, frameCount, animated };
}

// ---- 烘焙：逐帧展开成「最终骨矩阵」= 世界矩阵 × 逆绑定矩阵 ----
function compose(tx, ty, tz, rx, ry, rz, rw, sx, sy, sz, out, o) {
  const xx = rx * rx, yy = ry * ry, zz = rz * rz;
  const xy = rx * ry, xz = rx * rz, yz = ry * rz;
  const wx = rw * rx, wy = rw * ry, wz = rw * rz;
  out[o] = (1 - 2 * (yy + zz)) * sx;
  out[o + 1] = 2 * (xy + wz) * sx;
  out[o + 2] = 2 * (xz - wy) * sx;
  out[o + 3] = 0;
  out[o + 4] = 2 * (xy - wz) * sy;
  out[o + 5] = (1 - 2 * (xx + zz)) * sy;
  out[o + 6] = 2 * (yz + wx) * sy;
  out[o + 7] = 0;
  out[o + 8] = 2 * (xz + wy) * sz;
  out[o + 9] = 2 * (yz - wx) * sz;
  out[o + 10] = (1 - 2 * (xx + yy)) * sz;
  out[o + 11] = 0;
  out[o + 12] = tx;
  out[o + 13] = ty;
  out[o + 14] = tz;
  out[o + 15] = 1;
}

// out = a × b，列主序
function mul(a, ao, b, bo, out, oo) {
  for (let c = 0; c < 4; c++) {
    const b0 = b[bo + c * 4], b1 = b[bo + c * 4 + 1], b2 = b[bo + c * 4 + 2], b3 = b[bo + c * 4 + 3];
    for (let r = 0; r < 4; r++) {
      out[oo + c * 4 + r] = a[ao + r] * b0 + a[ao + 4 + r] * b1 + a[ao + 8 + r] * b2 + a[ao + 12 + r] * b3;
    }
  }
}

/** 预填充缺失帧（先向后沿用最近有效帧，再向前补齐，全缺则填入 base），使 bakeFrame 为 O(bc) 直接查表。 */
function ensureResolved(pack) {
  if (pack._resolved || !pack.frames) return;
  const { frames, frameCount: fc, base } = pack;
  const bc = pack.bones.length;
  const fillChan = (boneBase, at, len, fallback) => {
    let last = -1;
    for (let f = 0; f < fc; f++) {
      const o = boneBase + f * 10 + at;
      if (!Number.isNaN(frames[o])) last = o;
      else if (last >= 0) for (let k = 0; k < len; k++) frames[o + k] = frames[last + k];
    }
    if (last < 0) {
      for (let f = 0; f < fc; f++) {
        const o = boneBase + f * 10 + at;
        for (let k = 0; k < len; k++) frames[o + k] = fallback[k];
      }
      return;
    }
    let next = -1;
    for (let f = fc - 1; f >= 0; f--) {
      const o = boneBase + f * 10 + at;
      if (!Number.isNaN(frames[o])) next = o;
      else if (next >= 0) for (let k = 0; k < len; k++) frames[o + k] = frames[next + k];
    }
  };
  for (let i = 0; i < bc; i++) {
    const b = base[i], boneBase = i * fc * 10;
    fillChan(boneBase, 0, 3, b.s);
    fillChan(boneBase, 3, 4, b.r);
    fillChan(boneBase, 7, 3, b.t);
  }
  pack._resolved = true;
}

/** 返回 (boneCount + 1) × 16 个 float；最后一个槽位是单位矩阵，给"没有对应骨骼"的顶点用。 */
export function bakeFrame(pack, frame) {
  ensureResolved(pack);
  const bc = pack.bones.length;
  const local = new Float32Array(bc * 16);
  const world = new Float32Array(bc * 16);
  const out = new Float32Array((bc + 1) * 16);
  const f = pack.frames ? Math.max(0, Math.min(frame, pack.frameCount - 1)) : 0;
  if (pack.frames) {
    const fc = pack.frameCount;
    for (let i = 0; i < bc; i++) {
      const o = (i * fc + f) * 10;
      compose(
        pack.frames[o + 7], pack.frames[o + 8], pack.frames[o + 9],
        pack.frames[o + 3], pack.frames[o + 4], pack.frames[o + 5], pack.frames[o + 6],
        pack.frames[o], pack.frames[o + 1], pack.frames[o + 2],
        local, i * 16,
      );
    }
  } else {
    for (let i = 0; i < bc; i++) {
      const b = pack.base[i];
      compose(b.t[0], b.t[1], b.t[2], b.r[0], b.r[1], b.r[2], b.r[3], b.s[0], b.s[1], b.s[2], local, i * 16);
    }
  }
  for (let i = 0; i < bc; i++) {
    const parent = pack.bones[i].parent;
    if (parent >= 0 && parent < i) mul(world, parent * 16, local, i * 16, world, i * 16);
    else world.set(local.subarray(i * 16, i * 16 + 16), i * 16);
  }
  for (let i = 0; i < bc; i++) mul(world, i * 16, pack.bones[i].ibm, 0, out, i * 16);
  out.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], bc * 16);
  return out;
}
