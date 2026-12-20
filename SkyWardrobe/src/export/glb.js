// 带骨骼的 GLB：顶点保持游戏原始坐标系，绑定姿势 = 部件本身的绑定姿势，骨骼层级用 MMD 基础骨架（腰/上半身/首/頭/手/足…）
// 加上光遇的附加骨骼，导进 Blender 可以直接摆姿势。
import { floats, loadParts, loadRig, invert, multiply, translation, concat, download, srgbToLinear } from './common.js';
import { MODEL_SCALE } from '../config.js';
import { buildSkeleton } from './skeleton.js';

const FLOAT = 5126, UBYTE = 5121, USHORT = 5123, UINT = 5125;
const pad4 = (n) => (n + 3) & ~3;
const round6 = (v) => Math.round(v * 1e6) / 1e6;

class GlbWriter {
  json = {
    asset: { version: '2.0', generator: 'Sky 衣橱' }, scene: 0, scenes: [{ nodes: [] }],
    nodes: [], meshes: [], skins: [], materials: [], textures: [], images: [],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    buffers: [{ byteLength: 0 }], bufferViews: [], accessors: [],
  };
  chunks = [];
  length = 0;

  #view(bytes) {
    // 快照中的数据不再修改，保留字节视图，最后合并文件时才复制。
    const buf = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const padding = pad4(buf.length) - buf.length;
    this.json.bufferViews.push({ buffer: 0, byteOffset: this.length, byteLength: bytes.byteLength });
    this.chunks.push(buf);
    if (padding) this.chunks.push(new Uint8Array(padding));
    this.length += buf.length + padding;
    return this.json.bufferViews.length - 1;
  }
  accessor(data, componentType, type, count, extra) {
    this.json.accessors.push({ bufferView: this.#view(data), componentType, count, type, ...extra });
    return this.json.accessors.length - 1;
  }
  position(pos) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = pos[i + k];
        if (v < min[k]) min[k] = v;
        if (v > max[k]) max[k] = v;
      }
    }
    return this.accessor(pos, FLOAT, 'VEC3', pos.length / 3, { min, max });
  }
  indices(idx) {
    let maxIdx = 0;
    for (let i = 0; i < idx.length; i++) if (idx[i] > maxIdx) maxIdx = idx[i];
    const big = maxIdx >= 65535;
    const IndexArray = big ? Uint32Array : Uint16Array;
    return this.accessor(idx instanceof IndexArray ? idx : new IndexArray(idx), big ? UINT : USHORT, 'SCALAR', idx.length);
  }
  image(png) {
    this.json.images.push({ bufferView: this.#view(png), mimeType: 'image/png' });
    this.json.textures.push({ sampler: 0, source: this.json.images.length - 1 });
    return this.json.textures.length - 1;
  }
  node(n) { this.json.nodes.push(n); return this.json.nodes.length - 1; }

  finish() {
    // glTF 可选数组不能留空，纯色部件也不需要采样器。
    if (!this.json.images.length) {
      delete this.json.images;
      delete this.json.textures;
      delete this.json.samplers;
    }
    if (!this.json.skins.length) delete this.json.skins;
    this.json.buffers[0].byteLength = this.length;
    const json = new TextEncoder().encode(JSON.stringify(this.json));
    const jsonPadded = new Uint8Array(pad4(json.length)).fill(0x20);
    jsonPadded.set(json);
    const head = new DataView(new ArrayBuffer(20));
    head.setUint32(0, 0x46546c67, true); head.setUint32(4, 2, true);
    head.setUint32(8, 12 + 8 + jsonPadded.length + 8 + this.length, true);
    head.setUint32(12, jsonPadded.length, true); head.setUint32(16, 0x4e4f534a, true);
    const binHead = new DataView(new ArrayBuffer(8));
    binHead.setUint32(0, this.length, true); binHead.setUint32(4, 0x004e4942, true);
    return concat([new Uint8Array(head.buffer), jsonPadded, new Uint8Array(binHead.buffer), ...this.chunks]);
  }
}

export async function exportGLB({ meshes, animInfo, liftY = 0 }) {
  const [rig, parts] = await Promise.all([loadRig(animInfo), loadParts(meshes)]);
  const sk = buildSkeleton(rig);
  const w = new GlbWriter();

  // 骨骼层级：Root → MMD 骨架。关节 local = inv(父绑定) × 自己绑定（纯平移）。
  // 骨骼绑定姿势和顶点在同一个（游戏原始）坐标系里，位置直接使用，不做镜像，
  // 否则摆姿势时关节的旋转中心会和顶点错位。
  const bones = sk.bones;
  const root = w.node({ name: 'Root', children: [] });
  // 垫高是世界空间的米数。蒙皮顶点跟随骨架，不能再平移一次网格。
  const lift = liftY / MODEL_SCALE;
  if (lift) w.json.nodes[root].translation = [0, lift, 0];
  w.json.scenes[0].nodes.push(root);
  const boneNode = bones.map((b) => {
    const local = b.parent != null ? multiply(invert(translation(bones[b.parent].pos)), translation(b.pos)) : translation(b.pos);
    return w.node({ name: b.name, matrix: Array.from(local, round6) });
  });
  bones.forEach((b, i) => {
    const host = b.parent != null ? w.json.nodes[boneNode[b.parent]] : w.json.nodes[root];
    (host.children ??= []).push(boneNode[i]);
  });

  const materialIds = new Map();
  const textureIds = new Map();
  const material = (m, png) => {
    const texKey = m.texture?.userData?.url ?? '';
    const key = `${texKey}|${m.color.join(',')}|${m.transparent ? m.opacity : 1}|${m.alphaTest}|${m.transparent ? 1 : 0}`;
    if (materialIds.has(key)) return materialIds.get(key);
    const pbr = { metallicFactor: 0, roughnessFactor: 1, baseColorFactor: [...m.color.map(srgbToLinear), m.transparent ? m.opacity : 1] };
    if (texKey) {
      if (!textureIds.has(m.texture)) textureIds.set(m.texture, w.image(png));
      pbr.baseColorTexture = { index: textureIds.get(m.texture) };
    }
    const matDef = { pbrMetallicRoughness: pbr, doubleSided: true };
    if (m.transparent) matDef.alphaMode = 'BLEND';
    else if (m.alphaTest > 0) { matDef.alphaMode = 'MASK'; matDef.alphaCutoff = m.alphaTest; }
    else matDef.alphaMode = 'OPAQUE';
    w.json.materials.push(matDef);
    materialIds.set(key, w.json.materials.length - 1);
    return w.json.materials.length - 1;
  };

  for (const { mesh, mat, png } of parts) {
    const geo = mesh.geometry;
    const skinned = !!geo.getAttribute('boneIndices');
    const prim = { attributes: {} };
    let nodeExtra = {};

    if (skinned) {
      // 绑定姿势：顶点保持部件本地坐标，权重换成 MMD 骨架下标
      const pos = floats(geo, 'position'), nrm = floats(geo, 'normal'), uv = floats(geo, 'uv');
      const bi = geo.getAttribute('boneIndices').array, bw = geo.getAttribute('boneWeights').array;
      const count = pos.length / 3;
      const joints = [];                 // 这个部件用到的 MMD 骨骼
      const jointPos = new Map();
      const JointArray = bones.length <= 256 ? Uint8Array : Uint16Array;
      const J = new JointArray(count * 4);
      let W = new Uint8Array(count * 4);
      const weights = [0, 0, 0, 0];
      const mapJoint = (bone) => {
        if (!jointPos.has(bone)) { jointPos.set(bone, joints.length); joints.push(bone); }
        return jointPos.get(bone);
      };
      for (let i = 0; i < count; i++) {
        let sum = 0, used = 0;
        const base4 = i * 4;
        for (let k = 0; k < 4; k++) {
          const bone = sk.slotToBone[bi[base4 + k]];
          const weight = bw[base4 + k];
          if (bone < 0 || !weight) continue;
          const jIdx = mapJoint(bone);
          let dup = -1;
          for (let u = 0; u < used; u++) if (J[base4 + u] === jIdx) { dup = u; break; }
          if (dup >= 0) weights[dup] += weight;
          else { J[base4 + used] = jIdx; weights[used++] = weight; }
          sum += weight;
        }
        if (!sum) { // 无权重顶点挂到根骨，避免塌陷
          J[base4] = mapJoint(0);
          weights[0] = sum = 255;
          used = 1;
        }
        // glTF 的归一化字节权重之和必须为 255。丢弃无效骨槽后若不满足，整件改用浮点。
        if (sum !== 255 && W instanceof Uint8Array) {
          const expanded = new Float32Array(W.length);
          for (let j = 0; j < base4; j++) expanded[j] = W[j] / 255;
          W = expanded;
        }
        const divisor = W instanceof Uint8Array ? 1 : sum;
        for (let k = 0; k < used; k++) W[base4 + k] = weights[k] / divisor;
      }
      if (!joints.length) joints.push(0);
      // 穿戴偏移（斗篷/鞋/颈饰）在游戏里是蒙皮之后再平移的，这里直接加进绑定姿势的顶点
      const { x, y, z } = mesh.position;
      for (let i = 0; i < pos.length; i += 3) { pos[i] += x; pos[i + 1] += y; pos[i + 2] += z; }
      prim.attributes.POSITION = w.position(pos);
      if (nrm) prim.attributes.NORMAL = w.accessor(nrm, FLOAT, 'VEC3', count);
      if (uv) prim.attributes.TEXCOORD_0 = w.accessor(uv, FLOAT, 'VEC2', count);
      prim.attributes.JOINTS_0 = w.accessor(J, JointArray === Uint8Array ? UBYTE : USHORT, 'VEC4', count);
      prim.attributes.WEIGHTS_0 = W instanceof Uint8Array
        ? w.accessor(W, UBYTE, 'VEC4', count, { normalized: true })
        : w.accessor(W, FLOAT, 'VEC4', count);
      const ibm = new Float32Array(joints.length * 16);
      joints.forEach((b, j) => ibm.set(invert(translation(bones[b].pos)), j * 16));
      w.json.skins.push({
        joints: joints.map((b) => boneNode[b]), skeleton: root,
        inverseBindMatrices: w.accessor(ibm, FLOAT, 'MAT4', joints.length),
      });
      nodeExtra = { skin: w.json.skins.length - 1 };
    } else {
      if (lift) nodeExtra.translation = [0, lift, 0];
      // 没有骨骼的部件：和蒙皮部件同一个空间（部件本地坐标 + 穿戴偏移）
      const pos = floats(geo, 'position'), nrm = floats(geo, 'normal'), uv = floats(geo, 'uv');
      const { x, y, z } = mesh.position;
      for (let i = 0; i < pos.length; i += 3) { pos[i] += x; pos[i + 1] += y; pos[i + 2] += z; }
      prim.attributes.POSITION = w.position(pos);
      if (nrm) prim.attributes.NORMAL = w.accessor(nrm, FLOAT, 'VEC3', pos.length / 3);
      if (uv) prim.attributes.TEXCOORD_0 = w.accessor(uv, FLOAT, 'VEC2', pos.length / 3);
    }
    prim.indices = w.indices(geo.index.array);
    prim.material = material(mat, png);
    w.json.meshes.push({ primitives: [prim] });
    w.json.scenes[0].nodes.push(w.node({ mesh: w.json.meshes.length - 1, ...nodeExtra }));
  }
  download(w.finish(), 'sky-outfit-skinned.glb', 'model/gltf-binary');
}
