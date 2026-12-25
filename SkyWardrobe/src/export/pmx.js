// MMD PMX 2.0（zip：model.pmx + 贴图 PNG）。顶点 = 绑定姿势，骨架同 GLB，权重一律写 BDEF4
// （mmd_tools 对 BDEF1/BDEF2 的读取和规范有出入，统一用 BDEF4 最稳）。
import { bakePart, loadParts, loadRig, zipChunks, download } from './common.js';
import { buildSkeleton } from './skeleton.js';

function writer(initial = 65536) {
  let buf = new Uint8Array(initial);
  let dv = new DataView(buf.buffer);
  let pos = 0;
  const ensure = (n) => {
    if (pos + n <= buf.length) return;
    let nextLen = buf.length;
    while (nextLen < pos + n) nextLen *= 2;
    const next = new Uint8Array(nextLen);
    next.set(buf.subarray(0, pos));
    buf = next;
    dv = new DataView(buf.buffer);
  };
  const w = {
    u8: (v) => { ensure(1); buf[pos++] = v & 255; },
    u16: (v) => { ensure(2); dv.setUint16(pos, v, true); pos += 2; },
    u32: (v) => { ensure(4); dv.setUint32(pos, v >>> 0, true); pos += 4; },
    f32: (v) => { ensure(4); dv.setFloat32(pos, v, true); pos += 4; },
    raw: (b) => { ensure(b.length); buf.set(b, pos); pos += b.length; },
    str(s) { // UTF-16LE，长度前缀是字节数
      const len = s.length * 2;
      w.u32(len);
      ensure(len);
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        buf[pos++] = c & 255;
        buf[pos++] = c >> 8;
      }
    },
    out: () => buf.subarray(0, pos),
  };
  return w;
}

export async function exportPMX({ meshes, animInfo, liftY = 0 }) {
  const [rig, parts] = await Promise.all([loadRig(animInfo), loadParts(meshes)]);
  const sk = buildSkeleton(rig, { withIK: true });
  const scale = 1 / 15;
  // PMX 是左手系，正面朝 -z：游戏坐标只镜像 x，面序同时反转。骨骼和顶点必须做同样的变换
  const bones = sk.bones.map((b) => ({ ...b, parent: b.parent ?? -1, pos: [-b.pos[0] * scale, b.pos[1] * scale + liftY, b.pos[2] * scale] }));

  // 材质 + 贴图；同材质的部件必须连续排列，面才能按材质分段
  const textureFiles = new Map(); // texture → 文件名
  const materials = [];
  const materialOf = new Map();
  const ordered = [];
  let vertexCount = 0, indexCount = 0;
  // MMD 按材质顺序绘制：镂空和半透明排在不透明之后，否则会挡掉后画的部件。同类按穿搭层次，与换装先后无关。
  const layer = ({ mat }) => (mat.transparent ? 2 : mat.alphaTest > 0 ? 1 : 0);
  parts.sort((a, b) => layer(a) - layer(b) || a.mesh.renderOrder - b.mesh.renderOrder);
  for (const { mesh, mat: m, png } of parts) {
    let file = null;
    if (png) {
      if (!textureFiles.has(m.texture)) textureFiles.set(m.texture, { file: `tex${textureFiles.size}.png`, data: png });
      file = textureFiles.get(m.texture).file;
    }
    const key = (file ?? '') + '|' + m.color.join(',') + '|' + (m.transparent ? m.opacity : 1);
    if (!materialOf.has(key)) {
      materialOf.set(key, materials.length);
      materials.push({ name: 'mat_' + materials.length, color: m.color, alpha: m.transparent ? m.opacity : 1, file, indexCount: 0 });
    }
    const mat = materialOf.get(key);
    const { index, attributes } = mesh.geometry;
    materials[mat].indexCount += index.count;
    vertexCount += attributes.position.count;
    indexCount += index.count;
    ordered.push({ mesh, mat });
  }
  ordered.sort((a, b) => a.mat - b.mat);

  // 面索引是无符号数，按合并后的顶点总数选宽度。
  const vertexBytes = vertexCount <= 65536 ? 2 : 4;
  // 骨骼索引有符号，-1 表示没有父骨。计入 IK 和附加骨骼后再选宽度。
  const boneBytes = bones.length <= 128 ? 1 : bones.length <= 32768 ? 2 : 4;
  // BDEF4 每顶点 12 个浮点数、1 个类型字节、4 个骨骼索引和 1 个边缘倍率。
  // 给骨架和材质等预留 16 KiB，不够时 writer 仍会扩容。
  const vertexStride = 53 + 4 * boneBytes;
  const w = writer(vertexCount * vertexStride + indexCount * vertexBytes + 16384);
  const boneIndex = boneBytes === 1 ? w.u8 : boneBytes === 2 ? w.u16 : w.u32;
  const vertexIndex = vertexBytes === 2 ? w.u16 : w.u32;
  w.raw(new TextEncoder().encode('PMX '));
  w.f32(2.0);
  w.u8(8); w.u8(0); w.u8(0);               // 8 个配置字节：UTF-16LE，无附加 UV
  w.u8(vertexBytes); w.u8(4); w.u8(4);    // 顶点、贴图、材质
  w.u8(boneBytes); w.u8(4); w.u8(4);      // 骨骼、变形、刚体
  for (const s of ['Sky 衣橱', 'SKY Wardrobe', 'Sky outfit export', 'Exported from SKY Wardrobe']) w.str(s);

  // 顶点
  w.u32(vertexCount);
  const base = [];
  const ids = [0, 0, 0, 0], ws = [0, 0, 0, 0];
  let offset = 0;
  // 按部件烘焙并写入，面索引仍从原网格读取，不保留整套顶点副本。
  for (const { mesh } of ordered) {
    const b = bakePart(mesh, null, liftY);
    base.push(offset);
    offset += b.count;
    const bi = mesh.geometry.getAttribute('boneIndices')?.array;
    const bw = mesh.geometry.getAttribute('boneWeights')?.array;
    for (let i = 0; i < b.count; i++) {
      w.f32(b.pos[i * 3]); w.f32(b.pos[i * 3 + 1]); w.f32(-b.pos[i * 3 + 2]); // bakePart 转过 180°，z 取回原值
      if (b.nrm) { w.f32(b.nrm[i * 3]); w.f32(b.nrm[i * 3 + 1]); w.f32(-b.nrm[i * 3 + 2]); } else { w.f32(0); w.f32(1); w.f32(0); }
      w.f32(b.uv ? b.uv[i * 2] : 0); w.f32(b.uv ? b.uv[i * 2 + 1] : 0);
      let activeCount = 0, sum = 0;
      if (bi) {
        const base4 = i * 4;
        for (let k = 0; k < 4; k++) {
          const bone = sk.slotToBone[bi[base4 + k]], weight = bw[base4 + k] / 255;
          if (bone == null || bone < 0 || weight <= 0) continue;
          let dup = -1;
          for (let u = 0; u < activeCount; u++) if (ids[u] === bone) { dup = u; break; }
          if (dup >= 0) ws[dup] += weight;
          else { ids[activeCount] = bone; ws[activeCount] = weight; activeCount++; }
          sum += weight;
        }
      }
      if (!activeCount) {
        ids[0] = 0;
        ws[0] = sum = 1;
        activeCount = 1;
      }
      for (let k = 0; k < activeCount; k++) ws[k] /= sum;
      for (let k = activeCount; k < 4; k++) { ids[k] = 0; ws[k] = 0; }
      w.u8(2);                              // BDEF4
      boneIndex(ids[0]); boneIndex(ids[1]); boneIndex(ids[2]); boneIndex(ids[3]);
      w.f32(ws[0]); w.f32(ws[1]); w.f32(ws[2]); w.f32(ws[3]);
      w.f32(0);                             // 边缘倍率
    }
  }

  // 面
  w.u32(indexCount);
  ordered.forEach(({ mesh }, k) => {
    const off = base[k], idx = mesh.geometry.index.array;
    for (let j = 0; j < idx.length; j += 3) {
      vertexIndex(off + idx[j]); vertexIndex(off + idx[j + 2]); vertexIndex(off + idx[j + 1]);
    }
  });

  // 贴图表
  const texNames = [...textureFiles.values()].map((t) => t.file);
  w.u32(texNames.length);
  texNames.forEach((n) => w.str(n));

  // 材质
  w.u32(materials.length);
  for (const m of materials) {
    w.str(m.name); w.str(m.name);
    m.color.forEach(w.f32); w.f32(m.alpha);
    w.f32(0); w.f32(0); w.f32(0); w.f32(32);   // 高光色 + 高光强度
    m.color.forEach((c) => w.f32(c * 0.5));     // 环境色随漫反射，固定灰色会冲淡染色
    w.u8(1);                                    // 双面
    [0, 0, 0, 1, 1].forEach(w.f32);             // 描边色 + 描边粗细
    w.u32(m.file ? texNames.indexOf(m.file) : 0xffffffff);
    w.u32(0xffffffff); w.u8(0);                 // 无球面贴图
    w.u8(1); w.u8(1);                           // 共享 toon 1
    w.str('');
    w.u32(m.indexCount);
  }

  // 骨骼
  w.u32(bones.length);
  for (const b of bones) {
    w.str(b.name); w.str(b.name);
    b.pos.forEach(w.f32);
    boneIndex(b.parent);
    w.u32(0);
    w.u16(0x001e | (b.ik ? 0x0020 : 0));        // 可旋转/移动/显示/操作（+IK）
    [0, 0, 0].forEach(w.f32);                   // 连接偏移
    if (b.ik) {
      boneIndex(b.ik.target); w.u32(b.ik.loop); w.f32(b.ik.limit);
      w.u32(b.ik.links.length);
      for (const l of b.ik.links) {
        boneIndex(l.bone);
        if (l.min) { w.u8(1); l.min.forEach(w.f32); l.max.forEach(w.f32); } else w.u8(0);
      }
    }
  }

  w.u32(0);                                     // 变形
  // 显示帧：前两个固定是 Root（首个骨骼）和表情两个特殊帧，其余骨骼放进普通帧。
  w.u32(3);
  w.str('Root'); w.str('Root'); w.u8(1); w.u32(1); w.u8(0); boneIndex(0);
  w.str('表情'); w.str('Exp'); w.u8(1); w.u32(0);
  w.str('Default'); w.str('Default'); w.u8(0);
  w.u32(bones.length - 1);
  for (let i = 1; i < bones.length; i++) { w.u8(0); boneIndex(i); }
  w.u32(0); w.u32(0);                           // 刚体 / 约束

  const files = [{ name: 'model.pmx', data: w.out() }, ...[...textureFiles.values()].map((t) => ({ name: t.file, data: t.data }))];
  download(zipChunks(files), 'sky-outfit-pmx.zip', 'application/zip');
}
