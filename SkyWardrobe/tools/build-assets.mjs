// 把游戏原始资源（raw/）转成浏览器能直接吃的东西，输出到 public/assets/。
//
//   .mesh      → .skm       自定义二进制：顶点属性已经量化成 GPU 能直接读的格式，骨骼下标已经重映射
//   .ktx       → .webp/.png ETC2/ASTC 在这里软解一次，浏览器用原生解码器
//   .animpack  → .bin       逐帧展开成「最终骨矩阵」，运行时只剩 data.set()
//   icons/*.png→ .webp
//   outfitdefs → catalog.json 只保留运行时用得到的字段，材质参数、道具缩放等规则在这里算好
//
// 所有大文件名里都带内容哈希，所以可以放心设置 immutable 缓存。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { CATEGORIES } from '../src/config.js';
import { readMesh } from './lib/mesh-reader.mjs';
import { decodeKtx } from './lib/ktx.mjs';
import { parseAnimPack, bakeFrame } from './lib/animpack.mjs';
import { writeSkm } from './lib/skm.mjs';
import { materialFx } from './lib/material-fx.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const RAW = path.join(ROOT, 'raw');
const OUT = path.join(ROOT, 'public/assets');

// 前端只展示这些槽位。背饰（prop）的 421 件物品没有分类入口，不转换。
const SLOTS = ['body', 'feet', 'mask', 'face', 'neck', 'hair', 'hat', 'horn', 'wing'];

// 换装动作：名字 → [起始帧, 帧数]，区间对应 CharKidAnimPlayerAct 里逐段确认过的动作。
const ACT_CLIPS = {
  wingA: [1, 40], wingB: [41, 30], horn: [71, 40], hair: [121, 40],
  mask: [161, 40], face: [201, 40], legs: [1460, 30],
};
const ACT_BY_SLOT = {
  body: 'legs', feet: 'legs', mask: 'mask', hair: 'hair', hat: 'hair',
  horn: 'horn', face: 'face', neck: 'face', wing: ['wingA', 'wingB'],
};
// 待机站姿 = 两个换斗篷动作的最后一帧
const IDLE_POSES = { idleA: 40, idleB: 70 };

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const sha = (buf) => crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8);

fs.rmSync(OUT, { recursive: true, force: true });
for (const d of ['m', 't', 'i', 'a', 'sfx']) fs.mkdirSync(path.join(OUT, d), { recursive: true });

/** 写入带内容哈希的文件，返回相对 assets/ 的路径 */
function emit(dir, name, ext, buf) {
  const rel = `${dir}/${name}.${sha(buf)}.${ext}`;
  fs.writeFileSync(path.join(OUT, rel), buf);
  return rel;
}

// 骨架与动画
const pack = parseAnimPack(new Uint8Array(fs.readFileSync(path.join(RAW, 'CharKidAnimPlayerAct.animpack'))));
const boneCount = pack.bones.length;
log(`rig: ${boneCount} 骨, ${pack.frameCount} 帧`);

const bankFile = (frames) => {
  const out = new Float32Array(frames.length * (boneCount + 1) * 16);
  frames.forEach((f, i) => out.set(bakeFrame(pack, f), i * (boneCount + 1) * 16));
  return Buffer.from(out.buffer);
};
const poseNames = Object.keys(IDLE_POSES);
const poses = emit('a', 'poses', 'bin', bankFile(poseNames.map((n) => IDLE_POSES[n])));

const clips = {};
const frameList = [];
for (const [name, [start0, len]] of Object.entries(ACT_CLIPS)) {
  // 起点不能超过 总帧数-60
  const start = Math.max(0, Math.min(pack.frameCount - 60, start0));
  if (start !== start0) log(`警告: 动作 ${name} 的起始帧 ${start0} 超出动画库范围（共 ${pack.frameCount} 帧），已改为 ${start}`);
  clips[name] = { start: frameList.length, frames: len };
  for (let i = 0; i < len; i++) frameList.push(start + i);
}
const acts = emit('a', 'acts', 'bin', bankFile(frameList));

const rig = emit('a', 'rig', 'json', Buffer.from(JSON.stringify({
  bones: pack.bones.map((b) => ({ name: b.name.replace(/^.*:/, ''), parent: b.parent, ibm: Array.from(b.ibm) })),
})));

const normBone = (n) => n.replace(/^rig:/i, '');
const boneMatches = (mesh, anim) =>
  mesh === anim || normBone(mesh) === normBone(anim) ||
  (mesh && anim.endsWith(mesh)) || (anim && mesh.endsWith(anim));
const boneCache = new Map();
function mapBone(name) {
  if (!boneCache.has(name)) {
    const i = pack.bones.findIndex((b) => boneMatches(name, b.name));
    boneCache.set(name, i < 0 ? boneCount : i); // boneCount = 单位矩阵槽
  }
  return boneCache.get(name);
}

// 物品表
const defs = JSON.parse(fs.readFileSync(path.join(RAW, 'outfitdefs.json'), 'utf8'));
const isNpc = (it) => /^(NPC_|CharSkyNPC_)/.test(it.name) || /^CharSkyNPC_/.test(it.mesh || '');
const items = [];
for (const slot of defs.slots) {
  if (!SLOTS.includes(slot.key)) continue;
  for (const it of slot.items) if (!isNpc(it) && !(slot.key === 'body' && it.none)) items.push(it);
}

// 网格
const meshOut = new Map();   // meshFile → {url, skinned, hasUv1, unmapped}
const unmappedBones = new Map();
const needLight = new Set(items.filter((i) => i.attrib && !i.none).map((i) => i.meshFile));
let meshBytesIn = 0, meshBytesOut = 0, skipped = 0;

const swapLR = (n) => n.replace(/(^|:)(L|R)_/, (_, p, side) => p + (side === 'L' ? 'R_' : 'L_'));
function mapBoneArray(m, mirror = false) {
  const bones = new Uint8Array(m.boneIndices.length);
  for (let i = 0; i < bones.length; i++) {
    if (m.boneWeights[i] <= 0) continue;
    const rawName = m.boneNames[m.boneIndices[i]] ?? '';
    const name = mirror ? swapLR(rawName) : rawName;
    const b = mapBone(name);
    if (b === boneCount) unmappedBones.set(name, (unmappedBones.get(name) || 0) + 1);
    bones[i] = b;
  }
  return bones;
}
function duplicateMirrorX(m, bones) {
  const vc = m.positions.length / 3;
  const positions = new Float32Array(vc * 6);
  positions.set(m.positions, 0);
  for (let i = 0; i < vc; i++) {
    positions[(vc + i) * 3] = -m.positions[i * 3];
    positions[(vc + i) * 3 + 1] = m.positions[i * 3 + 1];
    positions[(vc + i) * 3 + 2] = m.positions[i * 3 + 2];
  }
  let normals = null;
  if (m.normals) {
    normals = new Float32Array(vc * 6);
    normals.set(m.normals, 0);
    for (let i = 0; i < vc; i++) {
      normals[(vc + i) * 3] = -m.normals[i * 3];
      normals[(vc + i) * 3 + 1] = m.normals[i * 3 + 1];
      normals[(vc + i) * 3 + 2] = m.normals[i * 3 + 2];
    }
  }
  const dup2 = (src) => {
    if (!src) return null;
    const d = new Float32Array(src.length * 2);
    d.set(src, 0);
    d.set(src, src.length);
    return d;
  };
  const indices = new Uint32Array(m.indices.length * 2);
  indices.set(m.indices, 0);
  const ic = m.indices.length;
  for (let i = 0; i < ic; i += 3) {
    indices[ic + i] = m.indices[i] + vc;
    indices[ic + i + 1] = m.indices[i + 2] + vc;
    indices[ic + i + 2] = m.indices[i + 1] + vc;
  }
  let boneSlots = null, boneWeights = null;
  if (bones) {
    const mirrorBones = mapBoneArray(m, true);
    boneSlots = new Uint8Array(bones.length * 2);
    boneSlots.set(bones, 0);
    boneSlots.set(mirrorBones, bones.length);
    boneWeights = dup2(m.boneWeights);
  }
  return { ...m, positions, normals, uv0: dup2(m.uv0), uv1: dup2(m.uv1), indices, boneSlots, boneWeights };
}

const meshKeys = new Map();
for (const it of items) {
  if (it.none || !it.meshFile) continue;
  const k = it.meshFile + (it.mirrorX ? '|mirror' : '');
  if (!meshKeys.has(k)) meshKeys.set(k, { file: it.meshFile, mirror: !!it.mirrorX });
}
for (const [k, { file, mirror }] of meshKeys) {
  const src = path.join(RAW, 'meshes', file);
  if (!fs.existsSync(src)) { skipped++; continue; }
  const buf = fs.readFileSync(src);
  const m = readMesh(buf);
  const skinned = !!(m.animated && m.boneNames && m.boneIndices);
  const bones = skinned ? mapBoneArray(m, false) : null;
  const useUv1 = !!m.uv1 && needLight.has(file);
  const payload = mirror
    ? duplicateMirrorX({ ...m, uv1: useUv1 ? m.uv1 : null }, bones)
    : { ...m, boneSlots: bones, uv1: useUv1 ? m.uv1 : null };
  const out = writeSkm(payload);
  const baseName = path.basename(file, '.mesh').replace(/(_(StripAnim|CompOcc|ZipPos|ZipUvs|StripUv13|StripNorm))+$/, '');
  const url = emit('m', mirror ? baseName + '_Mirror' : baseName, 'skm', out);
  meshOut.set(k, { url, skinned, hasUv1: useUv1 });
  meshBytesIn += buf.length; meshBytesOut += out.length;
}
log(`网格: ${meshOut.size} 个 (${(meshBytesIn / 1e6).toFixed(1)}MB → ${(meshBytesOut / 1e6).toFixed(1)}MB 未压缩), 跳过缺失 ${skipped}`);
if (unmappedBones.size) {
  log('内嵌骨架里有 animpack 没有的骨骼（绑到单位矩阵）:', [...unmappedBones].map(([n, c]) => `${n}×${c}`).join(', '));
}

// 共享迭代器，单个文件完成后立即补位，不等整批最慢的任务。
async function convertAll(files, limit, convert) {
  const queue = files.values();
  await Promise.all(Array.from({ length: Math.min(limit, files.length) }, async () => {
    for (const file of queue) await convert(file);
  }));
}

// 贴图
const texOut = new Map();
// 不透明材质用不到 alpha，但 MMD 会照着贴图 alpha 透出背景，所以这类引用单独丢掉该通道。
const OPAQUE = '|opaque';
async function convertTexture(key) {
  let rel = null;
  const file = key.replace(OPAQUE, '');
  const src = path.join(RAW, 'textures', file);
  if (fs.existsSync(src)) {
    const img = decodeKtx(new Uint8Array(fs.readFileSync(src)));
    if (img) {
      const { width, height, data } = img;
      let opaque = true;
      for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) { opaque = false; break; }
      const s = sharp(Buffer.from(data.buffer, data.byteOffset, data.length), { raw: { width, height, channels: 4 } });
      const name = path.basename(file, '.ktx');
      if (!opaque && !key.endsWith(OPAQUE)) {
        // 带透明度：WebP 会把全透明像素的 RGB 抹掉，这里保真用 PNG
        // sharp 的 effort / quality 等参数会启用调色板量化，这里不能传。
        rel = emit('t', name, 'png', await s.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer());
      } else {
        // 色带/遮罩/小图必须无损；大贴图用高质量有损
        const lossless = !opaque || width * height <= 256 * 256 || /ramp|mask|attrib|normal/.test(name);
        const buf = await s.removeAlpha().webp(lossless ? { lossless: true, effort: 6 } : { quality: 92, smartSubsample: true, effort: 6 }).toBuffer();
        rel = emit('t', name, 'webp', buf);
      }
    }
  }
  texOut.set(key, rel);
}

// 目录
const iconSet = new Set(fs.readdirSync(path.join(RAW, 'icons')));
const nz = (v) => Array.isArray(v) && v.some((x) => x) ? v : undefined;
const validOffset = (v) => (Array.isArray(v) && Math.abs(v[0]) < 0.9 && Math.abs(v[1]) < 0.9 ? nz(v) : undefined);

// 先按原顺序筛选可穿戴部件，共用贴图只排队一次。限制同时驻留的解码图数量。
const parts = new Map(SLOTS.map((key) => [key, []]));
const textures = new Set();
for (const it of items) {
  if (!parts.has(it.type)) continue;
  const mesh = it.none ? null : meshOut.get(it.meshFile + (it.mirrorX ? '|mirror' : ''));
  if (!it.none && !mesh) continue;
  const fx = materialFx(it, it.type);
  let diffuse = it.diffuse?.toLowerCase();
  if (diffuse && !fx?.transparent && !fx?.alphaTest) diffuse += OPAQUE;
  const light = mesh?.hasUv1 && it.attrib?.toLowerCase();
  if (diffuse) textures.add(diffuse);
  if (light) textures.add(light);
  parts.get(it.type).push({ it, mesh, diffuse, light, fx });
}
await convertAll([...textures], 4, convertTexture);
const failedTextures = [...textures].filter((key) => !texOut.get(key));

const slots = [];
let textureFail = 0;
for (const [key, entries] of parts) {
  const list = [];
  for (const { it, mesh, diffuse, light, fx } of entries) {
    if (diffuse && !texOut.get(diffuse)) textureFail++;
    const iconFile = it.iconFile || (it.icon ? `${it.icon}_100.png` : '');
    const o = it.offsets || {};
    list.push(clean({
      id: it.name,
      type: key, // 槽位：前端靠它决定穿到哪个部位，缺了会导致所有物品挤进同一个槽
      label: it.label || it.name,
      none: it.none || undefined,
      isDefault: it.isDefault || undefined,
      icon: iconSet.has(iconFile) ? iconFile.replace(/\.png$/, '.webp') : undefined,
      mesh: mesh?.url,
      skinned: mesh?.skinned || undefined,
      diffuse: texOut.get(diffuse) || undefined,
      light: texOut.get(light) || undefined,
      hsv: it.baseHsv && !(it.baseHsv[0] === 0 && it.baseHsv[1] === 0 && it.baseHsv[2] === 100) ? it.baseHsv : undefined,
      override: it.colorOverride || undefined,
      fx,
      // 穿戴偏移：只保留运行时用得到的
      off: clean({ neck: validOffset(o.neck), wing: validOffset(o.wing), footY: o.footY || undefined }),
    }));
  }
  list.sort((a, b) => (b.none ? 1 : 0) - (a.none ? 1 : 0));
  slots.push({ key, items: list });
}
function clean(obj) {
  for (const k of Object.keys(obj)) if (obj[k] === undefined || (obj[k] && typeof obj[k] === 'object' && !Array.isArray(obj[k]) && !Object.keys(obj[k]).length)) delete obj[k];
  return obj;
}
log(`贴图: ${texOut.size} 张（失败 ${failedTextures.length} 张，影响 ${textureFail} 件物品）`);
if (failedTextures.length) log('警告: 以下贴图缺失或无法解码，相关物品会显示成白模:', failedTextures.join(', '));

// 只转换衣橱用到的图标。分类栏和页面上的固定图标不一定出现在物品表里。
const usedIcons = new Set(CATEGORIES.map((c) => `${c.icon}.webp`));
for (const { items } of slots) for (const item of items) if (item.icon) usedIcons.add(item.icon);
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
for (const [, name] of html.matchAll(/assets\/i\/([\w.-]+\.webp)/g)) usedIcons.add(name);
const iconFiles = [...usedIcons].map((name) => name.replace(/\.webp$/, '.png'));
await convertAll(iconFiles, 16, async (f) => {
  await sharp(path.join(RAW, 'icons', f)).webp({ quality: 88, alphaQuality: 100, effort: 5 }).toFile(path.join(OUT, 'i', f.replace(/\.png$/, '.webp')));
});
log(`图标: ${iconFiles.length} 个`);

for (const f of fs.readdirSync(path.join(RAW, 'sfx'))) fs.copyFileSync(path.join(RAW, 'sfx', f), path.join(OUT, 'sfx', f));

// catalog.json
const catalog = {
  slots,
  anim: { slots: boneCount + 1, poses: { url: poses, names: poseNames }, acts: { url: acts, clips }, bySlot: ACT_BY_SLOT, rig },
};
const body = JSON.stringify(catalog);
catalog.build = sha(body);
fs.writeFileSync(path.join(OUT, 'catalog.json'), JSON.stringify(catalog));
const total = slots.reduce((n, s) => n + s.items.length, 0);
log(`catalog.json: ${total} 件物品, ${(fs.statSync(path.join(OUT, 'catalog.json')).size / 1024).toFixed(0)}KB, build=${catalog.build}`);
