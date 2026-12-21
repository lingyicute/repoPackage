import { bakePart, loadParts, zipChunks, download } from './common.js';

// 保留 toFixed 的舍入，直接去尾零，避免每个分量再做一次字符串与数字的往返转换。
function num(n) {
  const s = n.toFixed(6);
  if (!s.endsWith('0') || Math.abs(n) >= 1e21) return s;
  let end = s.length;
  while (s[end - 1] === '0') end--;
  if (s[end - 1] === '.') end--;
  const trimmed = s.slice(0, end);
  return trimmed === '-0' ? '0' : trimmed;
}

export async function exportOBJ({ meshes, pose, liftY }) {
  const textures = new Map(); // texture → 文件名
  const files = [];
  const objLines = ['# Sky 衣橱 OBJ 导出', 'mtllib model.mtl'];
  const mtlLines = [];
  // v / vt / vn 在 OBJ 里是三套独立的全局编号，缺 uv 或法线的部件不能占用对应编号
  let offV = 0, offT = 0, offN = 0;

  let i = 0;
  for (const { mesh, mat, png } of await loadParts(meshes)) {
    const b = bakePart(mesh, pose, liftY);
    let texFile = null;
    if (png) {
      if (!textures.has(mat.texture)) {
        const file = `tex${textures.size}.png`;
        textures.set(mat.texture, file);
        files.push({ name: file, data: png });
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
  download(zipChunks(files), 'sky-outfit.obj.zip', 'application/zip');
}
