import './style.css';
import { loadCatalog, prefetch, restoreTextures } from './assets.js';
import { createViewer, QUALITY_TIERS } from './viewer.js';
import { Character } from './character.js';
import { createUi } from './ui.js';
import { createLightPanel } from './light-panel.js';
import { playSfx, isMuted, setMuted } from './sfx.js';
import { ENV_ORDER, ENV_PRESETS } from './config.js';

const QUALITY_KEY = 'sky-wardrobe-quality';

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
  // 槽位以 catalog 的分组为准（兼容缺少 type 字段的旧 catalog / 缓存），并过滤掉 body 的虚拟「无」项、把「无」项统一排在首位
  for (const s of catalog.slots) {
    if (s.key === 'body') s.items = s.items.filter((it) => !it.none);
    else s.items.sort((a, b) => (b.none ? 1 : 0) - (a.none ? 1 : 0));
    for (const it of s.items) it.type = s.key;
  }
  const slotItems = (key) => catalog.slots.find((s) => s.key === key)?.items ?? [];

  // 初始穿搭：默认身体 + 默认发型
  const defaultOf = (key) => slotItems(key).find((i) => i.isDefault && !i.none) ?? slotItems(key).find((i) => !i.none);
  const defaultOutfit = () => ({ body: defaultOf('body'), hair: defaultOf('hair') });

  // viewer / character 在 UI 之后创建（FPS 指示器要用 ui），回调里用到它们时都已经就绪
  let viewer, character;
  const ui = createUi(catalog, {
    onHover: prefetch,
    async onPick(item) {
      const slot = item.type;
      const cur = character.worn[slot];
      // 选「无」但该槽位本来就空着 / 再次点击同一件身体 -> 不重复播动画和音效
      if ((item.none && !cur) || (slot === 'body' && cur?.id === item.id)) {
        character.cancelWear(slot);
        return;
      }

      playSfx('ObjectSelect');
      // 非身体槽位再次点击已穿物品 -> 脱下；身体选「无」则换回默认款
      const target = item.none || (!item.none && cur?.id === item.id)
        ? (slot === 'body' ? defaultOf('body') : null)
        : item;
      const ok = await wear(target, slot);
      if (!ok) return;
      playSfx('cloth_3_' + (1 + Math.floor(Math.random() * 4)));
      character.playActFor(slot);
    },
    async onUnwear(slot) {
      playSfx('ObjectSelect');
      // 身体不能空着，恢复默认款
      const ok = await wear(slot === 'body' ? defaultOf('body') : null, slot);
      if (ok) playSfx('cloth_3_' + (1 + Math.floor(Math.random() * 4)));
    },
  });

  let savedQuality = null;
  try {
    const raw = localStorage.getItem(QUALITY_KEY);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed < QUALITY_TIERS.length) savedQuality = parsed;
    }
  } catch {}
  viewer = createViewer($('#canvas'), $('.viewport'), {
    onFps: (v) => ui.setFps(v),
    onContextRestored: restoreTextures,
    quality: savedQuality,
    onQualityChange: (_, t) => ui.setQuality(t),
  });
  character = new Character(viewer, catalog.anim);

  async function wear(item, slot) {
    const ok = await character.wear(slot, item);
    if (ok) ui.setWorn(character.worn);
    return ok;
  }

  // 环境光 / 自由光影
  let envIndex = ENV_ORDER.indexOf('day');
  let lighting = presetToLighting(ENV_PRESETS.day);
  const applyLighting = () => viewer.setLighting(lighting);
  const panel = createLightPanel({
    container: $('.viewport'),
    anchorEl: $('#stageTools'),
    getState: () => lighting,
    setState: (patch) => {
      lighting = { ...lighting, ...patch };
      applyLighting();
      ui.setEnvLabel(`${ENV_PRESETS[ENV_ORDER[envIndex]].label} · 自定义`);
    },
    reset: () => selectEnv(envIndex),
    onToggle: (open) => ui.setLightOpen(open),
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
  ui.setMute(isMuted());
  ui.setQuality(QUALITY_TIERS[viewer.quality]);
  ui.bind('btnEnv', () => selectEnv((envIndex + 1) % ENV_ORDER.length));
  ui.bind('btnLight', () => panel.toggle());
  ui.bind('btnSpin', () => { spinning = !spinning; viewer.setSpin(spinning); ui.setSpin(spinning); });
  ui.bind('btnReset', () => viewer.resetCamera());
  ui.bind('btnMute', () => ui.setMute(setMuted(!isMuted())));
  ui.bind('btnQuality', () => {
    const next = (viewer.quality + 1) % QUALITY_TIERS.length;
    viewer.setQuality(next);
    try { localStorage.setItem(QUALITY_KEY, String(next)); } catch {}
  });
  ui.bind('btnAspect', () => {
    if (window.innerWidth <= 768) return;
    ui.toggleAspect();
    requestAnimationFrame(() => viewer.resize());
  });
  // 若窗口缩窄到移动端断点，自动退出桌面竖版包裹模式，避免布局冲突
  const mobileMq = matchMedia('(max-width: 768px)');
  mobileMq.addEventListener('change', (e) => {
    if (e.matches && $('.stage').classList.contains('stage--portrait')) {
      ui.toggleAspect(false);
      requestAnimationFrame(() => viewer.resize());
    }
  });

  ui.bind('btnResetOutfit', async () => {
    const def = defaultOutfit();
    const cur = character.worn;
    const keys = Object.keys(cur);
    if (keys.length === 2 && cur.body?.id === def.body?.id && cur.hair?.id === def.hair?.id) {
      character.cancelWear();
      return;
    }
    playSfx('ObjectSelect');
    const ok = await character.setOutfit(def);
    ui.setWorn(character.worn);
    if (ok) playSfx('cloth_3_' + (1 + Math.floor(Math.random() * 4)));
  });

  // 导出功能体积不小，用到才加载
  const exporter = (name) => async (e) => {
    const btn = e.currentTarget;
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = '导出中…';
    try {
      const snapshot = character.snapshotForExport();
      const mod = await import('./export/index.js');
      await mod[name](snapshot);
    } catch (err) {
      console.error(err);
      alert('导出失败：' + err.message);
    } finally {
      btn.textContent = label;
      btn.disabled = false;
    }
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
  const box = $('.viewport-loading');
  if (box) box.classList.add('is-loading', 'is-error');
  $('.loading-text').textContent = '加载失败：' + err.message;
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
