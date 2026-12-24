// 资源加载：catalog、网格、贴图、动画库。
//
// - 下载/解码走 Worker；
// - 同一个 URL 只请求一次（缓存的是 Promise）；
// - 贴图总共只有几十张，常驻；几何体做 LRU，当前穿着与加载中的不会被淘汰；
// - prefetch() 给「悬停预取」用，只下载和构建，不占 GPU（首次渲染时才上传）。
import { skmLayout } from './skm-layout.js';
import * as THREE from 'three';
import { fetchBuffer, fetchBitmap } from './asset-io.js';

const ROOT = new URL('assets/', document.baseURI).href;
export const assetUrl = (rel) => ROOT + rel;
export const iconUrl = (name) => (name ? assetUrl('i/' + name) : '');

// Worker 客户端
let worker = null;
let nextId = 1;
const pending = new Map();
try {
  worker = new Worker(new URL('./asset-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data: { id, result, error } }) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    if (error) p.reject(new Error(error)); else p.resolve(result);
  };
  worker.onerror = () => { // Worker 挂了：把挂起与后续请求全部无缝回退到主线程
    worker = null;
    for (const p of pending.values()) {
      (p.kind === 'bitmap' ? fetchBitmap(p.url, p.cache) : fetchBuffer(p.url, p.cache)).then(p.resolve, p.reject);
    }
    pending.clear();
  };
} catch { worker = null; }

function request(kind, relUrl, cache) {
  const url = assetUrl(relUrl);
  if (!worker) return kind === 'bitmap' ? fetchBitmap(url, cache) : fetchBuffer(url, cache);
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { kind, url, cache, resolve, reject });
    worker.postMessage({ id, kind, url, cache });
  });
}

// 解析失败的 200 响应可能已被永久缓存。只有重新解析成功后才恢复普通读取。
const invalidBuffers = new Set();
async function readBuffer(rel, parse) {
  const buf = await request('buffer', rel, invalidBuffers.has(rel) ? 'reload' : 'default');
  try {
    const result = parse(buf);
    invalidBuffers.delete(rel);
    return result;
  } catch (err) {
    invalidBuffers.add(rel);
    throw err;
  }
}

// catalog
export async function loadCatalog() {
  const res = await fetch(assetUrl('catalog.json'));
  if (!res.ok) throw new Error('catalog.json 加载失败 ' + res.status);
  return res.json();
}

// 解码也在 Worker 内完成。失败后下次加载或恢复时绕开永久缓存。
const failedBitmaps = new Set();
async function readBitmap(rel) {
  try {
    const bitmap = await request('bitmap', rel, failedBitmaps.has(rel) ? 'reload' : 'default');
    failedBitmaps.delete(rel);
    return bitmap;
  } catch (err) {
    failedBitmaps.add(rel);
    throw err;
  }
}

// 贴图（常驻）
const textures = new Map();
const created = new Map(); // rel → { tex, width, height }，上下文恢复时要用

// 恢复失败时材质仍引用原贴图，要在原对象上重试，不能只清空 URL 缓存。
const failedRestores = new Map();
export function retryTexture(rel) {
  return failedRestores.get(rel)?.();
}
globalThis.addEventListener?.('online', () => {
  for (const retry of [...failedRestores.values()]) retry();
});

/** 上传完 GPU 就不需要 CPU 侧的位图了，及时释放 */
function attachBitmap(tex, bitmap) {
  if (typeof ImageBitmap !== 'undefined' && tex.image instanceof ImageBitmap && tex.image !== bitmap) {
    tex.image.close();
  }
  tex.image = bitmap;
  tex.needsUpdate = true;
  tex.onUpdate = () => { bitmap.close(); tex.onUpdate = null; };
}

/**
 * WebGL 上下文丢失后，three 会用 tex.image 重新上传，而位图早已 close()，
 * 会抛 InvalidStateError 或得到空白贴图。占位图可能先上传，尺寸必须和原图一致，
 * 否则 WebGL 无法将原图写进已分配的不可变纹理存储。
 */
export function restoreTextures(invalidate) {
  return Promise.all([...created].map(async ([rel, { tex, width, height }]) => {
    if (failedRestores.has(rel)) return retryTexture(rel);
    if (tex.onUpdate) return; // 还没上传过，位图仍然有效
    const holder = document.createElement('canvas');
    holder.width = width;
    holder.height = height;
    tex.image = holder;
    tex.needsUpdate = true;
    // 只为画过占位图的贴图补帧，不能等所有历史穿搭的贴图都下载完。
    let shown = false;
    tex.onUpdate = () => { shown = true; tex.onUpdate = null; };
    async function reload() {
      failedRestores.delete(rel); // 联网和换装同时触发时只发一次请求
      let bitmap;
      try { bitmap = await readBitmap(rel); } catch {
        if (tex.image === holder) failedRestores.set(rel, reload);
        return;
      }
      if (tex.image !== holder) { bitmap.close(); return; } // 期间再次恢复了上下文
      attachBitmap(tex, bitmap);
      if (shown) invalidate?.();
    }
    return reload();
  }));
}

export function loadTexture(rel) {
  if (!rel) return Promise.resolve(null);
  retryTexture(rel);
  let p = textures.get(rel);
  if (!p) {
    p = readBitmap(rel).then((bitmap) => {
      const tex = new THREE.Texture(bitmap);
      tex.colorSpace = THREE.NoColorSpace;
      tex.flipY = false; // 位图第一行 = v 的起点，和构建时的 RGBA 行序一致
      tex.generateMipmaps = false;
      tex.minFilter = tex.magFilter = THREE.LinearFilter;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.needsUpdate = true;
      tex.userData.url = rel;
      tex.onUpdate = () => { bitmap.close(); tex.onUpdate = null; }; // 上传完 GPU 就不需要 CPU 侧的位图了
      created.set(rel, { tex, width: bitmap.width, height: bitmap.height });
      return tex;
    });
    p.catch(() => textures.delete(rel));
    textures.set(rel, p);
  }
  return p;
}

// 几何体（LRU）
const MAX_GEOMETRIES = 64;
const geometries = new Map();   // rel → { promise, refs, inflight }

// Float16BufferAttribute 构造时会复制传入的 typed array。保留它的半精度读写方法，
// 但让数据和其他属性一样直接指向 SKM。
function halfUv(buf, offset, count) {
  const attr = new THREE.Float16BufferAttribute([], 2);
  attr.array = new Uint16Array(buf, offset, count * 2);
  attr.count = count;
  return attr;
}

function buildGeometry(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x314d4b53) throw new Error('不是 SKM 文件'); // 'SKM1'
  const headerLen = dv.getUint32(4, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, headerLen)));
  const base = 8 + headerLen;
  const n = h.count;
  // 缺失偏移会被 TypedArray 当成 0，读到文件头也不会抛错。
  if (!Number.isSafeInteger(n) || n <= 0 || !Number.isSafeInteger(h.indexCount) || h.indexCount <= 0 || h.indexCount % 3 ||
      ![null, 'f16', 'f32'].includes(h.uv) || ![h.uv1, h.skinned, h.index32].every((v) => typeof v === 'boolean') ||
      !Array.isArray(h.bbox) || h.bbox.length !== 6 || !h.bbox.every(Number.isFinite) ||
      h.bbox.some((v, i) => i < 3 && v > h.bbox[i + 3])) throw new Error('SKM 网格头无效');
  const { at, size } = skmLayout(h);
  if (base % 4 || base + size !== buf.byteLength || Object.keys(at).some((k) => h.at?.[k] !== at[k])) {
    throw new Error('SKM 数据段错位');
  }
  const IndexArray = h.index32 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(buf, base + at.index, h.indexCount);
  for (let i = 0; i < indices.length; i++) {
    if (indices[i] >= n) throw new Error('SKM 顶点索引越界');
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, base + h.at.position, n * 3), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, base + h.at.normal, n * 4), 4, true));
  if (h.uv === 'f16') geo.setAttribute('uv', halfUv(buf, base + h.at.uv, n));
  else if (h.uv === 'f32') geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buf, base + h.at.uv, n * 2), 2));
  if (h.uv1) geo.setAttribute('auv1', halfUv(buf, base + h.at.uv1, n));
  if (h.skinned) {
    geo.setAttribute('boneIndices', new THREE.BufferAttribute(new Uint8Array(buf, base + h.at.bone, n * 4), 4));
    geo.setAttribute('boneWeights', new THREE.BufferAttribute(new Uint8Array(buf, base + h.at.weight, n * 4), 4, true));
  }
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.boundingBox = new THREE.Box3(new THREE.Vector3(...h.bbox.slice(0, 3)), new THREE.Vector3(...h.bbox.slice(3)));
  // 即使关闭视锥裁剪，three 首次排序也会求包围球。直接用 SKM 的包围盒，省去两遍顶点扫描。
  geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere());
  geo.boundingSphere.radius += 1e-5; // 覆盖 bbox 保留五位小数的舍入误差
  geo.userData.url = null;
  return geo;
}

export function loadGeometry(rel, { retain = false } = {}) {
  let e = geometries.get(rel);
  if (e) {
    geometries.delete(rel);
    geometries.set(rel, e); // 刷新 LRU 位置
    if (retain) e.refs++;
    return e.promise;
  }
  e = { refs: retain ? 1 : 0, inflight: 1, promise: null };
  e.promise = readBuffer(rel, buildGeometry)
    .then((g) => { g.userData.url = rel; return g; });
  e.promise.then(
    () => { e.inflight = 0; trim(); },
    () => { e.inflight = 0; geometries.delete(rel); },
  );
  geometries.set(rel, e);
  trim();
  return e.promise;
}

export const retainGeometry = (rel) => { const e = geometries.get(rel); if (e) e.refs++; };
export function releaseGeometry(rel) {
  const e = geometries.get(rel);
  if (e) e.refs = Math.max(0, e.refs - 1);
  trim();
}

function trim() {
  if (geometries.size <= MAX_GEOMETRIES) return;
  for (const [rel, e] of geometries) {
    if (geometries.size <= MAX_GEOMETRIES) break;
    if (e.refs > 0 || e.inflight > 0) continue;
    geometries.delete(rel);
    e.promise.then((g) => g.dispose(), () => {});
  }
}

// 动画库
const banks = new Map();
/** 返回 Float32Array：[帧][骨槽][16] */
export function loadBank(rel, expectedFloats) {
  if (!banks.has(rel)) {
    const p = readBuffer(rel, (b) => {
      // subarray 越界只会返回短帧，不能等到播放时才发现缺数据。
      if (expectedFloats != null && b.byteLength !== expectedFloats * Float32Array.BYTES_PER_ELEMENT) {
        throw new Error(`动画库长度不符: ${rel}`);
      }
      return new Float32Array(b);
    });
    p.catch(() => banks.delete(rel));
    banks.set(rel, p);
  }
  return banks.get(rel);
}

// 悬停预取
export function prefetch(item) {
  if (!item || item.none) return;
  loadGeometry(item.mesh).catch(() => {});
  loadTexture(item.diffuse).catch(() => {});
  loadTexture(item.light).catch(() => {});
}
