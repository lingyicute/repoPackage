// 导出器共用的小工具：矩阵、zip、下载、贴图转 PNG、把当前姿势烘焙进顶点。
import * as THREE from 'three';
import { assetUrl, loadBank } from '../assets.js';

// 矩阵（列主序 4x4，和 GLSL / three 一致）
export const translation = (p) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, p[0], p[1], p[2], 1]);

export function invert(m) {
  const out = new THREE.Matrix4().fromArray(m).invert();
  return Float32Array.from(out.elements);
}
export function multiply(a, b) {
  const out = new THREE.Matrix4().fromArray(a).multiply(new THREE.Matrix4().fromArray(b));
  return Float32Array.from(out.elements);
}

// 部件与顶点属性
export function collectParts(character) {
  const parts = [...character.parts.entries()].map(([slot, p]) => ({ slot, item: p.item, mesh: p.mesh }));
  if (!parts.length) throw new Error('当前没有可导出的模型');
  return parts;
}

/** 读出 float 版本的属性（自动处理归一化的 int8 / half float） */
export function floats(geo, name) {
  const a = geo.getAttribute(name);
  if (!a) return null;
  const n = Math.min(a.itemSize, name === 'normal' ? 3 : a.itemSize);
  const out = new Float32Array(a.count * n);
  const get = ['getX', 'getY', 'getZ', 'getW'];
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = a[get[k]](i) || 0;
  return out;
}

const GROUP = [-1 / 15, 0, 0, 0, 0, 1 / 15, 0, 0, 0, 0, -1 / 15, 0, 0, 0, 0, 1]; // 和场景里的 group 一致：缩放 1/15 + 绕 Y 转 180°

/**
 * 把部件烘焙到世界空间。pose 给了就先蒙皮（当前站姿），不给就是绑定姿势。
 * 返回 { pos, nrm, uv, idx, count }。
 */
export function bakePart(mesh, pose) {
  const geo = mesh.geometry;
  const src = floats(geo, 'position');
  const srcN = floats(geo, 'normal');
  const uv = floats(geo, 'uv');
  const count = src.length / 3;
  const bi = pose ? geo.getAttribute('boneIndices')?.array : null;
  const bw = pose ? geo.getAttribute('boneWeights')?.array : null;
  const t = mesh.position;
  const pos = new Float32Array(src.length);
  const nrm = srcN && new Float32Array(srcN.length);
  const m = new THREE.Matrix4(), v = new THREE.Vector3(), n = new THREE.Vector3();
  const skin = new THREE.Matrix4();
  const world = new THREE.Matrix4().set(
    GROUP[0], 0, 0, 0, 0, GROUP[5], 0, 0, 0, 0, GROUP[10], 0, 0, 0, 0, 1)
    .multiply(new THREE.Matrix4().makeTranslation(t.x, t.y, t.z));
  for (let i = 0; i < count; i++) {
    v.fromArray(src, i * 3);
    if (srcN) n.fromArray(srcN, i * 3);
    if (bi) {
      const e = skin.elements.fill(0);
      let wsum = 0;
      for (let k = 0; k < 4; k++) {
        const w = bw[i * 4 + k] / 255;
        if (!w) continue;
        wsum += w;
        m.fromArray(pose, bi[i * 4 + k] * 16);
        for (let j = 0; j < 16; j++) e[j] += m.elements[j] * w;
      }
      if (wsum > 0) {
        if (Math.abs(wsum - 1) > 1e-4) for (let j = 0; j < 16; j++) e[j] /= wsum;
        v.applyMatrix4(skin);
        if (srcN) n.transformDirection(skin);
      }
    }
    v.applyMatrix4(world);
    if (srcN) n.transformDirection(world);
    pos.set([v.x, v.y, v.z], i * 3);
    nrm?.set([n.x, n.y, n.z], i * 3);
  }
  return { pos, nrm, uv, idx: geo.index.array, count };
}

// 材质与贴图
export function materialInfo(mesh) {
  const u = mesh.material.uniforms;
  const override = u.uOverride.value;
  return {
    texture: override ? null : u.uTex.value,
    color: u.uTint.value.toArray(),
    opacity: u.uOpacity.value,
    transparent: mesh.material.transparent,
  };
}

/** 贴图转 PNG 字节。.png 资源直接取原文件，webp 走 canvas 转一次 */
const pngCache = new Map();
export function texturePng(tex) {
  const rel = tex.userData.url;
  if (!pngCache.has(rel)) {
    pngCache.set(rel, (async () => {
      const res = await fetch(assetUrl(rel));
      const blob = await res.blob();
      if (blob.type === 'image/png') return new Uint8Array(await blob.arrayBuffer());
      const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      c.getContext('2d').drawImage(bmp, 0, 0);
      bmp.close();
      return new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
    })());
  }
  return pngCache.get(rel);
}

// 骨架
let rigPromise = null;
export function loadRig(character) {
  rigPromise ??= fetch(assetUrl(character.animInfo.rig)).then((r) => r.json()).then((j) => j.bones);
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

export function zip(files) {
  const enc = new TextEncoder();
  const chunks = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data);
    const local = new Uint8Array(30), lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true);
    lv.setUint32(14, crc, true); lv.setUint32(18, f.data.length, true); lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, name.length, true);
    chunks.push(local, name, f.data);
    const entry = new Uint8Array(46), cv = new DataView(entry.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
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
  return concat([...chunks, ...central, end]);
}

export function concat(chunks) {
  const out = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0));
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}

export function download(data, name, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 6000);
}
