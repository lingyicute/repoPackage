// SKM1 各段按四字节对齐，偏移相对数据区起点。
export function skmLayout({ count, uv, uv1, skinned, indexCount, index32 }) {
  const at = { position: 0, normal: count * 12 };
  let size = count * 16;
  if (uv) { at.uv = size; size += count * (uv === 'f16' ? 4 : 8); }
  if (uv1) { at.uv1 = size; size += count * 4; }
  if (skinned) {
    at.bone = size;
    at.weight = size + count * 4;
    size += count * 8;
  }
  at.index = size;
  size += index32 ? indexCount * 4 : Math.ceil(indexCount / 2) * 4;
  return { at, size };
}
