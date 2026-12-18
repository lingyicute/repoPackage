import { collectParts, bakePart, materialInfo, texturePng, zip, download } from './common.js';

const num = (n) => (+n.toFixed(6)).toString();

export async function exportOBJ(character) {
  const pose = character.player.data;
  const textures = new Map(); // texture → 文件名
  const files = [];
  const objLines = ['# Sky 衣橱 OBJ 导出', 'mtllib model.mtl'];
  const mtlLines = [];
  // v / vt / vn 在 OBJ 里是三套独立的全局编号，缺 uv 或法线的部件不能占用对应编号
  let offV = 0, offT = 0, offN = 0;

  let i = 0;
  for (const { mesh } of collectParts(character)) {
    const b = bakePart(mesh, pose);
    const mat = materialInfo(mesh);
    let texFile = null;
    if (mat.texture?.userData?.url) {
      if (!textures.has(mat.texture)) {
        const file = `tex${textures.size}.png`;
        textures.set(mat.texture, file);
        files.push({ name: file, data: await texturePng(mat.texture) });
      }
      texFile = textures.get(mat.texture);
    }

    objLines.push(`o part_${i}`, `usemtl mat_${i}`);
    for (let j = 0; j < b.count; j++) {
      objLines.push(`v ${num(b.pos[j * 3])} ${num(b.pos[j * 3 + 1])} ${num(b.pos[j * 3 + 2])}`);
    }
    if (b.uv) {
      for (let j = 0; j < b.count; j++) objLines.push(`vt ${num(b.uv[j * 2])} ${num(1 - b.uv[j * 2 + 1])}`);
    }
    if (b.nrm) {
      for (let j = 0; j < b.count; j++) {
        objLines.push(`vn ${num(b.nrm[j * 3])} ${num(b.nrm[j * 3 + 1])} ${num(b.nrm[j * 3 + 2])}`);
      }
    }
    const mode = b.uv && b.nrm ? 3 : b.nrm ? 2 : b.uv ? 1 : 0;
    const ref = (k) => {
      const v = k + 1 + offV, t = k + 1 + offT, n = k + 1 + offN;
      return mode === 3 ? `${v}/${t}/${n}` : mode === 2 ? `${v}//${n}` : mode === 1 ? `${v}/${t}` : `${v}`;
    };
    for (let j = 0; j < b.idx.length; j += 3) {
      objLines.push(`f ${ref(b.idx[j])} ${ref(b.idx[j + 1])} ${ref(b.idx[j + 2])}`);
    }
    offV += b.count;
    if (b.uv) offT += b.count;
    if (b.nrm) offN += b.count;

    const [r, g, bl] = mat.color;
    mtlLines.push(`newmtl mat_${i}`, 'Ka 0.05 0.05 0.05', `Kd ${num(r)} ${num(g)} ${num(bl)}`, 'Ks 0 0 0', 'illum 2');
    if (mat.transparent) mtlLines.push(`d ${num(mat.opacity)}`);
    if (texFile) {
      mtlLines.push(`map_Kd ${texFile}`);
      if (mat.transparent || mat.alphaTest > 0) mtlLines.push(`map_d ${texFile}`);
    }
    mtlLines.push('');
    i++;
  }
  const enc = new TextEncoder();
  files.unshift(
    { name: 'model.obj', data: enc.encode(objLines.join('\n') + '\n') },
    { name: 'model.mtl', data: enc.encode(mtlLines.join('\n')) },
  );
  download(zip(files), 'sky-outfit.obj.zip', 'application/zip');
}
