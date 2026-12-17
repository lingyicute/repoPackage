// DOM 层：分类栏、物品网格、已穿列表、工具栏。不碰 three.js，只通过回调和外界说话。
import { CATEGORIES } from './config.js';
import { iconUrl } from './assets.js';

const $ = (s) => document.querySelector(s);
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
const HOVER_DELAY = 90; // 鼠标划过不算，停一会儿才预取

function icon(name) {
  const img = document.createElement('img');
  img.alt = '';
  img.draggable = false;
  img.src = iconUrl(name) || BLANK;
  return img;
}

export function createUi(catalog, { onPick, onUnwear, onHover }) {
  const itemsOf = new Map(catalog.slots.map((s) => [s.key, s.items]));
  const catBar = $('.cat-bar');
  const grid = $('.item-grid');
  const wornList = $('.worn-list');
  const search = $('.search-input');
  let category = CATEGORIES[0].id;
  let query = '';
  let worn = {};
  const shown = new Map();   // id → item（当前网格里的）
  const buttons = new Map(); // id → button

  // 所有图标加载失败都回退成透明图
  document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.src = BLANK; }, true);

  // 分类栏
  for (const cat of CATEGORIES) {
    const btn = document.createElement('button');
    btn.className = 'cat-btn' + (cat.id === category ? ' is-active' : '');
    btn.dataset.cat = cat.id;
    btn.title = cat.label;
    btn.setAttribute('aria-label', cat.label);
    btn.append(icon(cat.icon + '.webp'));
    const n = document.createElement('span');
    n.className = 'cat-count';
    n.textContent = itemsOf.get(cat.id)?.length ?? 0;
    btn.append(n);
    catBar.append(btn);
  }
  catBar.addEventListener('click', (e) => {
    const btn = e.target.closest('.cat-btn');
    if (!btn) return;
    catBar.querySelector('.is-active')?.classList.remove('is-active');
    btn.classList.add('is-active');
    category = btn.dataset.cat;
    renderGrid();
  });
  catBar.addEventListener('wheel', (e) => { // 滚轮横向滚动分类栏
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); catBar.scrollLeft += e.deltaY; }
  }, { passive: false });

  // 物品网格
  function renderGrid() {
    const q = query.trim().toLowerCase();
    const list = (itemsOf.get(category) ?? []).filter((it) => !q || it.label.toLowerCase().includes(q) || it.id.toLowerCase().includes(q));
    $('#panelCount').textContent = list.length;
    shown.clear(); buttons.clear();
    grid.replaceChildren();
    if (!list.length) {
      grid.insertAdjacentHTML('beforeend', '<p class="grid-empty">没有找到物品</p>');
      return;
    }
    const frag = document.createDocumentFragment();
    for (const item of list) {
      const btn = document.createElement('button');
      btn.className = 'item-btn' + (item.none ? ' is-none' : '');
      btn.dataset.id = item.id;
      btn.title = item.label;
      btn.setAttribute('role', 'option');
      const img = icon(item.icon);
      img.loading = 'lazy';
      btn.append(img);
      frag.append(btn);
      shown.set(item.id, item);
      buttons.set(item.id, btn);
    }
    grid.append(frag);
    markActive();
  }

  function markActive() {
    // 该分类没穿东西时，高亮「无」选项
    const id = worn[category]?.id ?? itemsOf.get(category)?.find((i) => i.none)?.id;
    for (const [bid, btn] of buttons) {
      const active = bid === id;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active);
    }
  }

  const itemOf = (e) => shown.get(e.target.closest('.item-btn')?.dataset.id);
  grid.addEventListener('click', (e) => { const it = itemOf(e); if (it) onPick(it); });

  let hoverTimer = 0;
  const hover = (e) => {
    const it = itemOf(e);
    clearTimeout(hoverTimer);
    if (it) hoverTimer = setTimeout(() => onHover(it), HOVER_DELAY);
  };
  grid.addEventListener('pointerover', hover);
  grid.addEventListener('focusin', hover);
  grid.addEventListener('pointerleave', () => clearTimeout(hoverTimer));
  grid.addEventListener('touchstart', (e) => { const it = itemOf(e); if (it) onHover(it); }, { passive: true });

  search.addEventListener('input', () => { query = search.value; renderGrid(); });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { search.value = query = ''; renderGrid(); }
  });

  // 已穿列表
  function renderWorn() {
    wornList.replaceChildren();
    const rows = CATEGORIES.filter((c) => worn[c.id]);
    if (!rows.length) {
      wornList.innerHTML = '<div class="worn-empty">还没有穿上任何物品</div>';
      return;
    }
    for (const cat of rows) {
      const item = worn[cat.id];
      const row = document.createElement('div');
      row.className = 'worn-item';
      row.innerHTML = '<div class="worn-icon"></div><div class="worn-info"><span class="worn-cat"></span><span class="worn-name"></span></div>';
      row.querySelector('.worn-icon').append(icon(item.icon));
      row.querySelector('.worn-cat').textContent = cat.label;
      row.querySelector('.worn-name').textContent = item.label;
      const rm = document.createElement('button');
      rm.className = 'worn-remove';
      rm.textContent = '×';
      rm.title = '脱下';
      rm.onclick = () => onUnwear(cat.id);
      row.append(rm);
      wornList.append(row);
    }
  }

  // 工具栏
  const panel = $('.wardrobe');
  $('#btnTools').onclick = (e) => {
    const collapsed = $('#stageTools').classList.toggle('is-collapsed');
    e.currentTarget.textContent = collapsed ? '▸' : '▾';
  };
  $('#btnHidePanel').onclick = () => { panel.classList.add('is-hidden'); $('#btnShowPanel').classList.add('is-visible'); };
  $('#btnShowPanel').onclick = () => { panel.classList.remove('is-hidden'); $('#btnShowPanel').classList.remove('is-visible'); };

  const total = [...itemsOf.values()].reduce((n, l) => n + l.filter((i) => !i.none).length, 0);
  $('#itemCount').textContent = total;
  renderGrid();
  renderWorn();

  return {
    setWorn(next) { worn = next; markActive(); renderWorn(); },
    setLoading(on) { $('.viewport-loading').classList.toggle('is-loading', on); },
    setEnv(id, label) { $('#envLabel').textContent = label; $('#btnEnv').className = `tool-btn tool-btn--env is-${id}`; },
    setFps(v) { $('#fpsLabel').textContent = v == null ? '休眠' : v; },
    setSpin(on) { $('#btnSpin').classList.toggle('is-active', on); },
    bind(id, fn) { $('#' + id).addEventListener('click', fn); },
    toggleAspect() {
      const portrait = $('.stage').classList.toggle('stage--portrait');
      $('#btnAspect').classList.toggle('is-active', portrait);
    },
  };
}
