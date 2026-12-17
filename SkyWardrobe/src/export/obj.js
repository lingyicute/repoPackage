import { collectParts, bakePart, materialInfo, texturePng, zip, download } from './common.js';

const num = (n) => (+n.toFixed(6)).toString();

export async function exportOBJ(character) {
  const pose = character.player.data;
  const textures = new Map(); // texture → 文件名
  const files = [];
  let obj = '# Sky 衣橱 OBJ 导出\nmtllib model.mtl\n';
  let mtl = '';
  let offset = 0;

  let i = 0;
  for (const { mesh } of collectParts(character)) {
    const b = bakePart(mesh, pose);
    const mat = materialInfo(mesh);
    let texFile = null;
    if (mat.texture) {
      if (!textures.has(mat.texture)) {
        const file = `tex${textures.size}.png`;
        textures.set(mat.texture, file);
        files.push({ name: file, data: await texturePng(mat.texture) });
      }
      texFile = textures.get(mat.texture);
    }

    obj += `o part_${i}\nusemtl mat_${i}\n`;
    for (let j = 0; j < b.count; j++) obj += `v ${num(b.pos[j * 3])} ${num(b.pos[j * 3 + 1])} ${num(b.pos[j * 3 + 2])}\n`;
    if (b.uv) for (let j = 0; j < b.count; j++) obj += `vt ${num(b.uv[j * 2])} ${num(1 - b.uv[j * 2 + 1])}\n`;
    if (b.nrm) for (let j = 0; j < b.count; j++) obj += `vn ${num(b.nrm[j * 3])} ${num(b.nrm[j * 3 + 1])} ${num(b.nrm[j * 3 + 2])}\n`;
    const ref = (k) => {
      const v = k + 1 + offset;
      return b.uv && b.nrm ? `${v}/${v}/${v}` : b.nrm ? `${v}//${v}` : b.uv ? `${v}/${v}` : `${v}`;
    };
    for (let j = 0; j < b.idx.length; j += 3) obj += `f ${ref(b.idx[j])} ${ref(b.idx[j + 1])} ${ref(b.idx[j + 2])}\n`;
    offset += b.count;

    const [r, g, bl] = mat.color;
    mtl += `newmtl mat_${i}\nKa 0.05 0.05 0.05\nKd ${num(r)} ${num(g)} ${num(bl)}\nKs 0 0 0\nillum 2\n`;
    if (mat.transparent) mtl += `d ${num(mat.opacity)}\n`;
    if (texFile) mtl += `map_Kd ${texFile}\n`;
    mtl += '\n';
    i++;
  }
  const enc = new TextEncoder();
  files.unshift({ name: 'model.obj', data: enc.encode(obj) }, { name: 'model.mtl', data: enc.encode(mtl) });
  download(zip(files), 'sky-outfit.obj.zip', 'application/zip');
}
