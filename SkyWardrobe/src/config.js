// 运行时用到的常量。资源相关的规则（材质、动画区间、偏移）已经在构建期写进 catalog.json。

export const CATEGORIES = [
  { id: 'body', label: '身体', icon: 'UiOutfitBodyClassicPants_100' },
  { id: 'feet', label: '鞋', icon: 'UiOutfitFeetAP10Overalls_100' },
  { id: 'mask', label: '面具', icon: 'UiOutfitMaskBasic_100' },
  { id: 'face', label: '脸', icon: 'UiOutfitFaceAP28RoundGlasses_100' },
  { id: 'neck', label: '颈饰', icon: 'UiOutfitNeckAP07BowTie_100' },
  { id: 'hair', label: '发型', icon: 'UiOutfitHairBraidSideSmall_100' },
  { id: 'hat', label: '帽子', icon: 'UiOutfitHatAP24ClassicEars_100' },
  { id: 'horn', label: '头饰', icon: 'UiOutfitHornAP09Yeti_100' },
  { id: 'wing', label: '斗篷', icon: 'UiOutfitCape_30003030' },
];

// 渲染顺序（透明的斗篷在后面）
export const SLOT_ORDER = ['body', 'mask', 'hair', 'hat', 'horn', 'face', 'neck', 'wing', 'feet'];

export const ENV_ORDER = ['dawn', 'day', 'afternoon', 'night'];
export const ENV_PRESETS = {
  dawn: { label: '黎明', bg: 0x2b2431, ambient: 0x616b85, ambientInt: 0.55, key: 0xff8c47, keyInt: 1.15, keyPos: [-5, 7, -6], fill: 0x5973b3, fillInt: 0.32 },
  day: { label: '白天', bg: 0x4a6072, ambient: 0x808c94, ambientInt: 0.6, key: 0xfff2dc, keyInt: 1.5, keyPos: [-4, 8, -5], fill: 0x7ab3e6, fillInt: 0.5 },
  afternoon: { label: '午后', bg: 0x54473a, ambient: 0x6b666b, ambientInt: 0.5, key: 0xffad59, keyInt: 1.35, keyPos: [5, 6, -4], fill: 0x617ab3, fillInt: 0.34 },
  night: { label: '夜晚', bg: 0x0d1122, ambient: 0x384061, ambientInt: 0.38, key: 0x7394ff, keyInt: 0.85, keyPos: [-4, 7, -5], fill: 0x334073, fillInt: 0.25 },
};

// 角色模型单位是游戏世界的 15 倍；游戏里面朝 +z，转 180° 让正面朝向相机
export const MODEL_SCALE = 1 / 15;

export const FRAME_RATE = 30;
// 有布料/星光动画时，静止后继续动多久（毫秒）。超过就冻结，渲染循环休眠
export const IDLE_ANIM_LINGER = 4000;
