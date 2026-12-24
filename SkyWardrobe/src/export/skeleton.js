import { invert } from './common.js';

// MMD 基础骨架：腰为根，头/手/身体/腿。src 是光遇骨骼名，位置取它的绑定姿势。
const MAIN = [
  ['腰', null, 'M_hip'], ['下半身', '腰', 'M_hip'], ['上半身', '下半身', 'M_spine'], ['上半身2', '上半身', 'M_chest'],
  ['首', '上半身2', 'M_neckRoot'], ['頭', '首', 'M_head'],
  ['左肩', '上半身2', 'L_shoulder'], ['左腕', '左肩', 'L_armRoot'], ['左ひじ', '左腕', 'L_elbow'], ['左手首', '左ひじ', 'L_hand'],
  ['右肩', '上半身2', 'R_shoulder'], ['右腕', '右肩', 'R_armRoot'], ['右ひじ', '右腕', 'R_elbow'], ['右手首', '右ひじ', 'R_hand'],
  ['左足', '下半身', 'L_legRoot'], ['左ひざ', '左足', 'L_knee'], ['左足首', '左ひざ', 'L_foot'], ['左つま先', '左足首', 'L_toe'],
  ['右足', '下半身', 'R_legRoot'], ['右ひざ', '右足', 'R_knee'], ['右足首', '右ひざ', 'R_foot'], ['右つま先', '右足首', 'R_toe'],
];

/**
 * @param rig  构建期导出的骨架 [{name, parent, ibm}]（名字已去掉 "charKidRigRef:" 前缀）
 * @returns {{ bones: {name, parent, pos, ik?}[], slotToBone: Int32Array }}
 *   slotToBone[骨骼槽] = MMD 骨骼下标，-1 表示这个槽没有对应骨骼（单位矩阵槽）
 */
export function buildSkeleton(rig, { withIK = false } = {}) {
  const src = new Map();
  for (const b of rig) {
    const bind = invert(b.ibm);
    src.set(b.name, { pos: [bind[12], bind[13], bind[14]], parent: b.parent >= 0 ? rig[b.parent].name : null });
  }

  const bones = [], index = new Map(), bySrc = new Map();
  for (const [name, parent, from] of MAIN) {
    const own = src.get(from)?.pos;
    const fallback = parent ? bones[index.get(parent)].pos : [0, 0, 0];
    index.set(name, bones.length);
    // 腰和下半身共用胯骨：按 MMD 惯例，权重和附加子骨归下半身，否则转下半身时胯部不跟着动。
    if (!bySrc.has(from) || name === '下半身') bySrc.set(from, bones.length);
    bones.push({ name, parent: parent ? index.get(parent) : null, pos: [...(own ?? fallback)] });
  }
  if (withIK) {
    for (const side of ['左', '右']) {
      const foot = src.get(side === '左' ? 'L_foot' : 'R_foot')?.pos ?? [0, 0, 0];
      const link = (n) => ({ bone: index.get(side + n) });
      index.set(side + '足ＩＫ', bones.length);
      bones.push({
        name: side + '足ＩＫ', parent: null, pos: [foot[0], foot[1], foot[2]],
        ik: { target: index.get(side + '足首'), loop: 40, limit: 2.0,
          links: [{ ...link('ひざ'), min: [-Math.PI, 0, 0], max: [0, 0, 0] }, link('足')] },
      });
    }
  }
  // 其余光遇骨骼（头发/披风/AUX…）保留原名，挂到原来的父骨骼上
  const addExtra = (name) => {
    if (bySrc.has(name)) return bySrc.get(name);
    const rec = src.get(name);
    if (!rec) return -1;
    const parent = rec.parent ? addExtra(rec.parent) : -1;
    bySrc.set(name, bones.length);
    bones.push({ name, parent: parent >= 0 ? parent : null, pos: [...rec.pos] });
    return bones.length - 1;
  };
  for (const name of src.keys()) addExtra(name);

  const slotToBone = new Int32Array(rig.length + 1).fill(-1);
  rig.forEach((b, i) => { slotToBone[i] = bySrc.get(b.name) ?? -1; });
  return { bones, slotToBone };
}
