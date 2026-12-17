// MMD PMX 2.0（zip：model.pmx + 贴图 PNG）。顶点 = 绑定姿势，骨架同 GLB，权重一律写 BDEF4
// （mmd_tools 对 BDEF1/BDEF2 的读取和规范有出入，统一用 BDEF4 最稳）。
import { collectParts, bakePart, materialInfo, texturePng, loadRig, concat, zip, download } from './common.js';
import { buildSkeleton } from './skeleton.js';

function writer() {
  const chunks = [];
  const view = (n, fn) => { const b = new Uint8Array(n); fn(new DataView(b.buffer)); chunks.push(b); };
  const w = {
    u8: (v) => chunks.push(new Uint8Array([v & 255])),
    u16: (v) => view(2, (d) => d.setUint16(0, v, true)),
    u32: (v) => view(4, (d) => d.setUint32(0, v >>> 0, true)),
    f32: (v) => view(4, (d) => d.setFloat32(0, v, true)),
    raw: (b) => chunks.push(b),
    str(s) { // UTF-16LE，长度前缀是字节数
      const b = new Uint8Array(s.length * 2);
      for (let i = 0; i < s.length; i++) { b[i * 2] = s.charCodeAt(i) & 255; b[i * 2 + 1] = s.charCodeAt(i) >> 8; }
      w.u32(b.length); chunks.push(b);
    },
    out: () => concat(chunks),
  };
  return w;
}

export async function exportPMX(character) {
  const parts = collectParts(character);
  const rig = await loadRig(character);
  const sk = buildSkeleton(rig, { withIK: true });
  const scale = 1 / 15;
  // 顶点在 bakePart 里绕 Y 转了 180°（x、z 取反），骨骼位置必须做同样的变换，权重才对得上
  const bones = sk.bones.map((b) => ({ ...b, parent: b.parent ?? -1, pos: [-b.pos[0] * scale, b.pos[1] * scale, -b.pos[2] * scale] }));

  // 材质 + 贴图；同材质的部件必须连续排列，面才能按材质分段
  const textureFiles = new Map(); // texture → 文件名
  const materials = [];
  const materialOf = new Map();
  const baked = [];
  for (const { mesh } of parts) {
    const m = materialInfo(mesh);
    let file = null;
    if (m.texture) {
      if (!textureFiles.has(m.texture)) textureFiles.set(m.texture, { file: `tex${textureFiles.size}.png`, data: await texturePng(m.texture) });
      file = textureFiles.get(m.texture).file;
    }
    const key = (file ?? '') + '|' + m.color.join(',') + '|' + m.opacity;
    if (!materialOf.has(key)) {
      materialOf.set(key, materials.length);
      materials.push({ name: 'mat_' + materials.length, color: m.color, alpha: m.transparent ? m.opacity : 1, file, tris: 0 });
    }
    const mat = materialOf.get(key);
    baked.push({ mesh, mat, b: bakePart(mesh, null) });
  }
  baked.sort((a, b) => a.mat - b.mat);
  for (const p of baked) materials[p.mat].tris += p.b.idx.length / 3;

  const w = writer();
  w.raw(new TextEncoder().encode('PMX '));
  w.f32(2.0);
  w.u8(8); w.u8(0); w.u8(0);               // 8 个配置字节：UTF-16LE，无附加 UV
  for (let i = 0; i < 6; i++) w.u8(4);     // 各类索引宽度 4 字节
  for (const s of ['Sky 衣橱', 'SKY Wardrobe', 'Sky outfit export', 'Exported from SKY Wardrobe']) w.str(s);

  // 顶点
  w.u32(baked.reduce((n, p) => n + p.b.count, 0));
  const base = [];
  let offset = 0;
  for (const { mesh, b } of baked) {
    base.push(offset);
    offset += b.count;
    const bi = mesh.geometry.getAttribute('boneIndices')?.array;
    const bw = mesh.geometry.getAttribute('boneWeights')?.array;
    for (let i = 0; i < b.count; i++) {
      w.f32(b.pos[i * 3]); w.f32(b.pos[i * 3 + 1]); w.f32(b.pos[i * 3 + 2]);
      if (b.nrm) { w.f32(b.nrm[i * 3]); w.f32(b.nrm[i * 3 + 1]); w.f32(b.nrm[i * 3 + 2]); } else { w.f32(0); w.f32(1); w.f32(0); }
      w.f32(b.uv ? b.uv[i * 2] : 0); w.f32(b.uv ? b.uv[i * 2 + 1] : 0);
      const ids = [0, 0, 0, 0], ws = [1, 0, 0, 0];
      if (bi) {
        const active = [];
        for (let k = 0; k < 4; k++) {
          const bone = sk.slotToBone[bi[i * 4 + k]], weight = bw[i * 4 + k] / 255;
          if (bone >= 0 && weight > 0) active.push([bone, weight]);
        }
        const sum = active.reduce((s, a) => s + a[1], 0);
        if (sum > 0) {
          ws.fill(0);
          active.forEach(([bone, weight], k) => { ids[k] = bone; ws[k] = weight / sum; });
        }
      }
      w.u8(2);                              // BDEF4
      ids.forEach(w.u32); ws.forEach(w.f32);
      w.f32(0);                             // 边缘倍率
    }
  }

  // 面
  w.u32(baked.reduce((n, p) => n + p.b.idx.length, 0));
  baked.forEach(({ b }, k) => { for (const v of b.idx) w.u32(base[k] + v); });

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
    w.f32(0.5); w.f32(0.5); w.f32(0.5);         // 环境色
    w.u8(1);                                    // 双面
    [0, 0, 0, 1, 1].forEach(w.f32);             // 描边色 + 描边粗细
    w.u32(m.file ? texNames.indexOf(m.file) : 0xffffffff);
    w.u32(0xffffffff); w.u8(0);                 // 无球面贴图
    w.u8(1); w.u8(1);                           // 共享 toon 1
    w.str('');
    w.u32(m.tris * 3);
  }

  // 骨骼
  w.u32(bones.length);
  for (const b of bones) {
    w.str(b.name); w.str(b.name);
    b.pos.forEach(w.f32);
    w.u32(b.parent >= 0 ? b.parent : 0xffffffff);
    w.u32(0);
    w.u16(0x001e | (b.ik ? 0x0020 : 0));        // 可旋转/移动/显示/操作（+IK）
    [0, 0, 0].forEach(w.f32);                   // 连接偏移
    if (b.ik) {
      w.u32(b.ik.target); w.u32(b.ik.loop); w.f32(b.ik.limit);
      w.u32(b.ik.links.length);
      for (const l of b.ik.links) {
        w.u32(l.bone);
        if (l.min) { w.u8(1); l.min.forEach(w.f32); l.max.forEach(w.f32); } else w.u8(0);
      }
    }
  }

  w.u32(0);                                     // 变形
  w.u32(1); w.str('Default'); w.str('Default'); w.u8(0); // 显示帧
  w.u32(bones.length);
  bones.forEach((_, i) => { w.u8(0); w.u32(i); });
  w.u32(0); w.u32(0);                           // 刚体 / 约束

  const files = [{ name: 'model.pmx', data: w.out() }, ...[...textureFiles.values()].map((t) => ({ name: t.file, data: t.data }))];
  download(zip(files), 'sky-outfit-pmx.zip', 'application/zip');
}
