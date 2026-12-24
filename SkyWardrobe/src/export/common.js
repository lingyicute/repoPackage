// 导出器共用的小工具：矩阵、zip、下载、贴图转 PNG、把当前姿势烘焙进顶点。
import * as THREE from 'three';
import { assetUrl, loadBank } from '../assets.js';

// 矩阵（列主序 4x4，和 GLSL / three 一致）
export const translation = (p) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, p[0], p[1], p[2], 1]);

export const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

export function invert(m) {
  const out = new THREE.Matrix4().fromArray(m).invert();
  return Float32Array.from(out.elements);
}
export function multiply(a, b) {
  const out = new THREE.Matrix4().fromArray(a).multiply(new THREE.Matrix4().fromArray(b));
  return Float32Array.from(out.elements);
}

/** 读出 float 版本的属性（自动处理归一化的 int8 / half float，法线会统一归一化） */
export function floats(geo, name) {
  const a = geo.getAttribute(name);
  if (!a) return null;
  const count = a.count;
  const n = Math.min(a.itemSize, name === 'normal' ? 3 : a.itemSize);
  let out;
  if (a.array instanceof Float32Array && a.itemSize === n && !a.normalized) {
    // 导出器只读 UV；位置和法线会原地变换，必须保留独立副本。
    out = name === 'uv' ? a.array : new Float32Array(a.array);
  } else if (a.array instanceof Int8Array && a.normalized) {
    out = new Float32Array(count * n);
    const src = a.array, s = a.itemSize;
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < n; k++) out[i * n + k] = src[i * s + k] / 127;
    }
  } else if (a.isFloat16BufferAttribute || (a.array instanceof Uint16Array && !a.normalized)) {
    out = new Float32Array(count * n);
    const src = a.array, s = a.itemSize;
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < n; k++) out[i * n + k] = THREE.DataUtils.fromHalfFloat(src[i * s + k]) || 0;
    }
  } else {
    out = new Float32Array(count * n);
    const get = ['getX', 'getY', 'getZ', 'getW'];
    for (let i = 0; i < count; i++) for (let k = 0; k < n; k++) out[i * n + k] = a[get[k]](i) || 0;
  }
  if (name === 'normal' && n === 3) {
    for (let i = 0; i < count; i++) {
      const o = i * 3;
      const x = out[o], y = out[o + 1], z = out[o + 2];
      const len = Math.hypot(x, y, z);
      if (len > 1e-6) { out[o] = x / len; out[o + 1] = y / len; out[o + 2] = z / len; }
      else { out[o] = 0; out[o + 1] = 1; out[o + 2] = 0; }
    }
  }
  return out;
}

const GROUP = [-1 / 15, 0, 0, 0, 0, 1 / 15, 0, 0, 0, 0, -1 / 15, 0, 0, 0, 0, 1]; // 缩放 1/15 + 绕 Y 转 180°，导出模型正面朝 +z

/**
 * 把部件烘焙到世界空间。pose 给了就先蒙皮（当前站姿），不给就是绑定姿势。
 * 返回 { pos, nrm, uv, idx, count }。
 */
export function bakePart(mesh, pose, liftY = 0) {
  const geo = mesh.geometry;
  const pos = floats(geo, 'position');
  const nrm = floats(geo, 'normal');
  const uv = floats(geo, 'uv');
  const count = pos.length / 3;
  const bi = pose ? geo.getAttribute('boneIndices')?.array : null;
  const bw = pose ? geo.getAttribute('boneWeights')?.array : null;
  const t = mesh.position;
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  const skin = new THREE.Matrix4(), se = skin.elements;
  // Matrix4.set 是行主序：平移在第 4 列（n14/n24/n34）。此前把 liftY 写在第 4 行，
  // 会污染 w 分量，穿厚底鞋（footY ≠ 0）时导出的 OBJ 会整体变形。
  const world = new THREE.Matrix4().set(
    GROUP[0], 0, 0, 0, 0, GROUP[5], 0, liftY, 0, 0, GROUP[10], 0, 0, 0, 0, 1)
    .multiply(new THREE.Matrix4().makeTranslation(t.x, t.y, t.z));
  for (let i = 0; i < count; i++) {
    v.fromArray(pos, i * 3);
    if (nrm) n.fromArray(nrm, i * 3);
    if (bi) {
      se.fill(0);
      let wsum = 0;
      const base4 = i * 4;
      for (let k = 0; k < 4; k++) {
        const w = bw[base4 + k] / 255;
        if (!w) continue;
        wsum += w;
        const po = bi[base4 + k] * 16;
        for (let j = 0; j < 16; j++) se[j] += pose[po + j] * w;
      }
      if (wsum > 0) {
        if (Math.abs(wsum - 1) > 1e-4) for (let j = 0; j < 16; j++) se[j] /= wsum;
        v.applyMatrix4(skin);
        if (nrm) n.transformDirection(skin);
      }
    }
    v.applyMatrix4(world);
    if (nrm) n.transformDirection(world);
    pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
    if (nrm) { nrm[i * 3] = n.x; nrm[i * 3 + 1] = n.y; nrm[i * 3 + 2] = n.z; }
  }
  return { pos, nrm, uv, idx: geo.index.array, count };
}

// 材质与贴图
function materialInfo(mesh) {
  const u = mesh.material.uniforms;
  const override = u.uOverride?.value;
  const tex = u.uTex.value;
  const texUrl = tex?.userData?.url;
  const keepTex = !!texUrl && !(override && /^t\/white\./i.test(texUrl));
  return {
    texture: keepTex ? tex : null,
    color: u.uTint.value.toArray(),
    opacity: u.uOpacity.value,
    alphaTest: u.uAlphaTest?.value ?? 0,
    transparent: mesh.material.transparent,
  };
}

async function bitmapToPng(bmp) {
  if (typeof OffscreenCanvas !== 'undefined') {
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    c.getContext('2d').drawImage(bmp, 0, 0);
    return new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  }
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  const blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('PNG 编码失败'))), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

/** 贴图转 PNG 字节。.png 资源直接取原文件，webp 走 canvas 转一次 */
const pngCache = new Map();
const PNG_HEADER = [137, 80, 78, 71, 13, 10, 26, 10];
const PNG_END = [0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]; // IEND

function texturePng(tex) {
  const rel = tex.userData?.url;
  if (!rel) return Promise.resolve(null);
  // null 标记失败项：重试时绕过浏览器和 Service Worker 中可能损坏的副本。
  const cached = pngCache.get(rel);
  if (!cached) {
    const p = (async () => {
      const res = await fetch(assetUrl(rel), { cache: cached === null ? 'reload' : 'default' });
      if (!res.ok) throw new Error(`贴图加载失败 ${res.status}: ${rel}`);
      // 以流水线生成的扩展名为准。经画布重编码会丢失全透明像素的 RGB。
      if (rel.endsWith('.png')) {
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (!PNG_HEADER.every((v, i) => bytes[i] === v) ||
            !PNG_END.every((v, i) => bytes[bytes.length - PNG_END.length + i] === v)) {
          throw new Error('PNG 贴图不完整');
        }
        return bytes;
      }
      const blob = await res.blob();
      const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      try { return await bitmapToPng(bmp); } finally { bmp.close(); }
    })();
    p.catch(() => pngCache.set(rel, null));
    pngCache.set(rel, p);
  }
  return pngCache.get(rel);
}

// 每个槽位至多一张漫反射贴图。按 URL 共享转换任务，结果仍按穿搭顺序编号。
export function loadParts(meshes) {
  return Promise.all(meshes.map(async (mesh) => {
    const mat = materialInfo(mesh);
    const png = mat.texture ? await texturePng(mat.texture) : null;
    return { mesh, mat, png };
  }));
}

// 骨架
// 导出按名字合并骨骼并沿父链建树；无效层级不能进入共享缓存。
function validHierarchy(bones) {
  const names = new Set();
  for (const { name, parent } of bones) {
    if (typeof name !== 'string' || names.has(name) ||
        !Number.isInteger(parent) || parent < -1 || parent >= bones.length) return false;
    names.add(name);
  }
  // 标记每条路径的起点，遇到同一路径的节点说明存在环。
  const seen = new Int32Array(bones.length).fill(-1);
  for (let i = 0; i < bones.length; i++) {
    let j = i;
    while (j !== -1 && seen[j] === -1) {
      seen[j] = i;
      j = bones[j].parent;
    }
    if (j !== -1 && seen[j] === i) return false;
  }
  return true;
}

let rigPromise = null;
let reloadRig = false;
export function loadRig(animInfo) {
  if (!rigPromise) {
    rigPromise = fetch(assetUrl(animInfo.rig), { cache: reloadRig ? 'reload' : 'default' })
      .then((r) => { if (!r.ok) throw new Error(`骨架加载失败 ${r.status}`); return r.json(); })
      .then(({ bones }) => {
        // 最后一个骨槽是单位矩阵，不在骨架文件中。
        if (!Array.isArray(bones) || !bones.length ||
            (animInfo.slots != null && bones.length + 1 !== animInfo.slots) ||
            bones.some((b) => !b?.name || !Array.isArray(b.ibm) || b.ibm.length !== 16 || !b.ibm.every(Number.isFinite)) ||
            !validHierarchy(bones)) {
          throw new Error('骨架数据不完整');
        }
        return bones;
      });
    rigPromise.catch(() => { rigPromise = null; reloadRig = true; });
  }
  return rigPromise;
}
export { loadBank };

// zip（仅存储，不压缩）与下载
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (u8) => {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

export function zipChunks(files) {
  const enc = new TextEncoder();
  const chunks = [], central = [];
  let offset = 0;
  // DOS 时间戳：全零表示第 0 月第 0 日，解压出的文件日期会错乱。
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data);
    const local = new Uint8Array(30), lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true);
    lv.setUint16(10, time, true); lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true); lv.setUint32(18, f.data.length, true); lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, name.length, true);
    chunks.push(local, name, f.data);
    const entry = new Uint8Array(46), cv = new DataView(entry.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
    cv.setUint16(12, time, true); cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true); cv.setUint32(20, f.data.length, true); cv.setUint32(24, f.data.length, true);
    cv.setUint16(28, name.length, true); cv.setUint32(42, offset, true);
    central.push(entry, name);
    offset += 30 + name.length + f.data.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
  return [...chunks, ...central, end];
}

// Blob 会按顺序读取各视图的有效区间，不必先复制到整包大小的临时数组。
export function download(chunks, name, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(chunks, { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 6000);
}
