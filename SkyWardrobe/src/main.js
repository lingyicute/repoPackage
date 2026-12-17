import './style.css';
import { loadCatalog, prefetch } from './assets.js';
import { createViewer } from './viewer.js';
import { Character } from './character.js';
import { createUi } from './ui.js';
import { createLightPanel } from './light-panel.js';
import { playSfx } from './sfx.js';
import { ENV_ORDER, ENV_PRESETS } from './config.js';

const $ = (s) => document.querySelector(s);

// 光照状态：预设和自由调节共用一份
const hexStr = (n) => '#' + n.toString(16).padStart(6, '0');
function presetToLighting(p) {
  const [x, y, z] = p.keyPos;
  return {
    bg: hexStr(p.bg), ambient: hexStr(p.ambient), ambientInt: p.ambientInt,
    key: hexStr(p.key), keyInt: p.keyInt, fill: hexStr(p.fill), fillInt: p.fillInt,
    az: ((Math.atan2(x, z) * 180) / Math.PI + 360) % 360,
    el: (Math.asin(y / Math.hypot(x, y, z)) * 180) / Math.PI,
  };
}

async function main() {
  const catalog = await loadCatalog();
  // 槽位以 catalog 的分组为准（兼容缺少 type 字段的旧 catalog / 缓存）
  for (const s of catalog.slots) for (const it of s.items) it.type = s.key;
  const slotItems = (key) => catalog.slots.find((s) => s.key === key)?.items ?? [];

  // 初始穿搭：默认身体 + 默认发型
  const defaultOf = (key) => slotItems(key).find((i) => i.isDefault && !i.none) ?? slotItems(key).find((i) => !i.none);
  const defaultOutfit = () => ({ body: defaultOf('body'), hair: defaultOf('hair') });

  // viewer / character 在 UI 之后创建（FPS 指示器要用 ui），回调里用到它们时都已经就绪
  let viewer, character;
  const ui = createUi(catalog, {
    onHover: prefetch,
    async onPick(item) {
      playSfx('ObjectSelect');
      const slot = item.type;
      // 身体不能空着：选「无」时换回默认款
      await wear(item.none ? (slot === 'body' ? defaultOf('body') : null) : item, slot);
      playSfx('cloth_3_' + (1 + Math.floor(Math.random() * 4)));
      character.playActFor(slot);
    },
    async onUnwear(slot) {
      // 身体不能空着，脱下就换回默认款
      await wear(slot === 'body' ? defaultOf('body') : null, slot);
    },
  });

  viewer = createViewer($('#canvas'), $('.viewport'), { onFps: (v) => ui.setFps(v) });
  character = new Character(viewer, catalog.anim);

  async function wear(item, slot) {
    await character.wear(slot, item);
    ui.setWorn(character.worn);
  }

  // 环境光 / 自由光影
  let envIndex = ENV_ORDER.indexOf('day');
  let lighting = presetToLighting(ENV_PRESETS.day);
  const applyLighting = () => viewer.setLighting(lighting);
  const panel = createLightPanel({
    getState: () => lighting,
    setState: (patch) => { lighting = { ...lighting, ...patch }; applyLighting(); },
    reset: () => selectEnv(ENV_ORDER.indexOf('day')),
  });
  function selectEnv(i) {
    envIndex = i;
    const id = ENV_ORDER[i];
    lighting = presetToLighting(ENV_PRESETS[id]);
    applyLighting();
    ui.setEnv(id, ENV_PRESETS[id].label);
    panel.refresh();
  }
  selectEnv(envIndex);

  // 工具栏
  let spinning = viewer.controls.autoRotate;
  ui.setSpin(spinning);
  ui.bind('btnEnv', () => selectEnv((envIndex + 1) % ENV_ORDER.length));
  ui.bind('btnLight', () => panel.toggle());
  ui.bind('btnSpin', () => { spinning = !spinning; viewer.setSpin(spinning); ui.setSpin(spinning); });
  ui.bind('btnReset', () => { viewer.resetCamera(); selectEnv(ENV_ORDER.indexOf('day')); });
  ui.bind('btnAspect', () => { ui.toggleAspect(); setTimeout(viewer.resize, 300); });

  // 导出功能体积不小，用到才加载
  const exporter = (name) => async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const mod = await import('./export/index.js');
      await mod[name](character);
    } catch (err) {
      console.error(err);
      alert('导出失败：' + err.message);
    } finally { btn.disabled = false; }
  };
  ui.bind('btnExportObj', exporter('exportOBJ'));
  ui.bind('btnExportGlb', exporter('exportGLB'));
  ui.bind('btnExportPmx', exporter('exportPMX'));

  // 首屏
  await character.setOutfit(defaultOutfit());
  ui.setWorn(character.worn);
  ui.setLoading(false);
  // 首屏出来之后再悄悄把换装动画的数据拉下来
  (window.requestIdleCallback ?? setTimeout)(() => character.warmUp());
}

main().catch((err) => {
  console.error(err);
  $('.loading-text').textContent = '加载失败：' + err.message;
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
