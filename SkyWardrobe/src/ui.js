// DOM 层：分类栏、物品网格、已穿列表、工具栏。不碰 three.js，只通过回调和外界说话。
import { CATEGORIES } from './config.js';
import { iconUrl } from './assets.js';

const $ = (s) => document.querySelector(s);
const HOVER_DELAY = 90; // 鼠标划过不算，停一会儿才预取
const CAT_LABEL = new Map(CATEGORIES.map((c) => [c.id, c.label]));

function shortLabel(item) {
  return (item.label || item.id).replace(/^(Body|Hair|Hat|Horn|Mask|Face|Neck|Wing|Feet)\s+/i, '');
}

function makeFallback(item) {
  const span = document.createElement('span');
  span.className = 'item-fallback';
  span.textContent = shortLabel(item);
  return span;
}

function iconImg(name) {
  const img = document.createElement('img');
  img.alt = '';
  img.draggable = false;
  img.decoding = 'async';
  img.src = iconUrl(name);
  return img;
}

function makeMatches(q) {
  if (!q) return () => true;
  const terms = q.split(/\s+/).filter(Boolean);
  return (it) => {
    const hay = `${it.label} ${it.id}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  };
}

export function createUi(catalog, { onPick, onUnwear, onHover }) {
  const itemsOf = new Map(catalog.slots.map((s) => [s.key, s.items]));
  const catBar = $('.cat-bar');
  const grid = $('.item-grid');
  const wornList = $('.worn-list');
  const search = $('.search-input');
  const stageBody = $('.stage-body');
  let category = CATEGORIES[0].id;
  let query = '';
  let worn = {};
  const shown = new Map();      // key → item（当前网格里的）
  const buttons = new Map();    // key → button
  const btnCache = new Map();   // key → cached button（复用已解码的图标节点）
  const catCounts = new Map();  // catId → { btn, badge, total }
  let lastRenderSig = null;

  const keyOf = (item) => `${item.type}:${item.id}`;

  function getItemButton(item) {
    const key = keyOf(item);
    let btn = btnCache.get(key);
    if (!btn) {
      btn = document.createElement('button');
      btn.className = 'item-btn' + (item.none ? ' is-none' : '');
      btn.dataset.key = key;
      btn.title = item.none ? `脱下${CAT_LABEL.get(item.type) ?? ''}` : item.label;
      btn.setAttribute('aria-label', btn.title);
      btn.setAttribute('role', 'option');
      const current = worn[item.type];
      setActive(btn, current ? current.id === item.id : !!item.none);
      if (item.icon) {
        const img = iconImg(item.icon);
        img.loading = 'lazy';
        img.addEventListener('error', () => {
          if (btn.classList.contains('is-no-icon')) return;
          btn.classList.add('is-no-icon');
          img.remove();
          btn.append(makeFallback(item));
        }, { once: true });
        btn.append(img);
      } else {
        btn.classList.add('is-no-icon');
        btn.append(makeFallback(item));
      }
      btnCache.set(key, btn);
    }
    if (btn._catTag) {
      btn._catTag.remove();
      btn._catTag = null;
    }
    return btn;
  }

  // 分类栏
  for (const cat of CATEGORIES) {
    const btn = document.createElement('button');
    btn.className = 'cat-btn' + (cat.id === category ? ' is-active' : '');
    btn.dataset.cat = cat.id;
    btn.title = cat.label;
    btn.setAttribute('aria-label', cat.label);
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(cat.id === category));
    const img = iconImg(cat.icon + '.webp');
    img.addEventListener('error', () => { img.style.visibility = 'hidden'; }, { once: true });
    btn.append(img);
    const total = (itemsOf.get(cat.id) ?? []).filter((it) => !it.none).length;
    const n = document.createElement('span');
    n.className = 'cat-count';
    n.textContent = total;
    btn.append(n);
    catBar.append(btn);
    catCounts.set(cat.id, { btn, badge: n, total });
  }

  function selectCategory(catId, { scrollTab = false } = {}) {
    if (!itemsOf.has(catId)) return;
    const prev = catBar.querySelector('.is-active');
    if (prev) {
      prev.classList.remove('is-active');
      prev.setAttribute('aria-selected', 'false');
    }
    const rec = catCounts.get(catId);
    if (rec) {
      rec.btn.classList.add('is-active');
      rec.btn.setAttribute('aria-selected', 'true');
      if (scrollTab) rec.btn.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    }
    category = catId;
    renderGrid();
  }

  catBar.addEventListener('click', (e) => {
    const btn = e.target.closest('.cat-btn');
    if (!btn) return;
    selectCategory(btn.dataset.cat);
  });
  catBar.addEventListener('wheel', (e) => { // 滚轮横向滚动分类栏
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); catBar.scrollLeft += e.deltaY; }
  }, { passive: false });

  function updateCategoryBadges(q, matchFn) {
    for (const cat of CATEGORIES) {
      const rec = catCounts.get(cat.id);
      if (!rec) continue;
      if (!q) {
        rec.badge.textContent = rec.total;
        rec.btn.classList.remove('is-empty');
      } else {
        const count = (itemsOf.get(cat.id) ?? []).reduce((n, it) => n + (!it.none && matchFn(it) ? 1 : 0), 0);
        rec.badge.textContent = count;
        rec.btn.classList.toggle('is-empty', count === 0);
      }
    }
  }

  // 物品网格
  function renderGrid() {
    const q = query.trim().toLowerCase();
    const sig = `${category}\0${q}`;
    if (sig === lastRenderSig) return;
    lastRenderSig = sig;

    const matchFn = makeMatches(q);
    updateCategoryBadges(q, matchFn);
    const list = (itemsOf.get(category) ?? []).filter((it) => (!q || !it.none) && matchFn(it));
    shown.clear(); buttons.clear();
    grid.replaceChildren();
    grid.scrollTop = 0;

    const cross = [];
    if (q) {
      for (const cat of CATEGORIES) {
        if (cat.id === category) continue;
        for (const it of itemsOf.get(cat.id) ?? []) {
          if (!it.none && matchFn(it)) cross.push(it);
        }
      }
    }

    const appendCross = (frag, noteText) => {
      const note = document.createElement('p');
      note.className = 'grid-cross-note';
      note.textContent = noteText;
      frag.append(note);
      for (const item of cross) {
        const btn = getItemButton(item);
        const tag = document.createElement('span');
        tag.className = 'item-cat-tag';
        tag.textContent = CAT_LABEL.get(item.type) ?? item.type;
        btn.append(tag);
        btn._catTag = tag;
        const key = keyOf(item);
        frag.append(btn);
        shown.set(key, item);
        buttons.set(key, btn);
      }
    };

    if (list.length) {
      const realCount = q ? list.length + cross.length : list.filter((it) => !it.none).length;
      $('#panelCount').textContent = realCount;
      const frag = document.createDocumentFragment();
      for (const item of list) {
        const btn = getItemButton(item);
        const key = keyOf(item);
        frag.append(btn);
        shown.set(key, item);
        buttons.set(key, btn);
      }
      if (cross.length) {
        appendCross(frag, `其他分类另有 ${cross.length} 件匹配：`);
      }
      grid.append(frag);
      return;
    }

    if (cross.length) {
      $('#panelCount').textContent = cross.length;
      const frag = document.createDocumentFragment();
      appendCross(frag, `${CAT_LABEL.get(category)}无匹配，其他分类找到 ${cross.length} 件：`);
      grid.append(frag);
      return;
    }

    $('#panelCount').textContent = 0;
    grid.insertAdjacentHTML('beforeend', '<p class="grid-empty">没有找到物品</p>');
  }

  function setActive(btn, active) {
    if (!btn) return;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }

  function setWorn(next) {
    // 缓存中的按钮跨搜索和分类复用，只同步变化槽位的新旧选项。
    for (const { id } of CATEGORIES) {
      if (worn[id]?.id === next[id]?.id) continue;
      const none = itemsOf.get(id)?.find((i) => i.none);
      const prev = worn[id] ?? none, cur = next[id] ?? none;
      if (prev) setActive(btnCache.get(keyOf(prev)), false);
      if (cur) setActive(btnCache.get(keyOf(cur)), true);
    }
    worn = next;
    renderWorn();
  }

  const itemOf = (e) => shown.get(e.target.closest('.item-btn')?.dataset.key);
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

  search.addEventListener('input', () => { query = search.value; renderGrid(); });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (search.value || query)) {
      e.stopPropagation();
      search.value = query = '';
      renderGrid();
    }
  });

  // 已穿列表
  function locateItem(catId, item) {
    if (query) { search.value = query = ''; }
    selectCategory(catId, { scrollTab: true });
    const btn = buttons.get(keyOf(item));
    if (btn) {
      btn.scrollIntoView({ block: 'nearest' });
      btn.classList.remove('is-located');
      void btn.offsetWidth;
      btn.classList.add('is-located');
      btn.addEventListener('animationend', () => btn.classList.remove('is-located'), { once: true });
    }
  }

  function renderWorn() {
    wornList.replaceChildren();
    const rows = CATEGORIES.filter((c) => worn[c.id]);
    if (!rows.length) {
      wornList.innerHTML = '<div class="worn-empty">还没有穿上任何物品</div>';
      return;
    }
    const frag = document.createDocumentFragment();
    for (const cat of rows) {
      const item = worn[cat.id];
      const row = document.createElement('div');
      row.className = 'worn-item';
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.title = `定位到「${cat.label}」`;
      row.innerHTML = '<div class="worn-icon"></div><div class="worn-info"><span class="worn-cat"></span><span class="worn-name"></span></div>';
      const iconBox = row.querySelector('.worn-icon');
      if (item.icon) {
        const img = iconImg(item.icon);
        img.addEventListener('error', () => { img.remove(); iconBox.textContent = shortLabel(item).slice(0, 2); }, { once: true });
        iconBox.append(img);
      } else {
        iconBox.textContent = shortLabel(item).slice(0, 2);
      }
      row.querySelector('.worn-cat').textContent = cat.label;
      row.querySelector('.worn-name').textContent = item.label;
      row.addEventListener('click', (e) => {
        if (e.target.closest('.worn-remove')) return;
        locateItem(cat.id, item);
      });
      row.addEventListener('keydown', (e) => {
        if (e.target.closest('.worn-remove')) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          locateItem(cat.id, item);
        }
      });
      // 默认身体不可脱下，不展示无效的「×」按钮；非默认身体提供「恢复默认」按钮
      if (!(cat.id === 'body' && item.isDefault)) {
        const rm = document.createElement('button');
        rm.className = 'worn-remove';
        rm.textContent = cat.id === 'body' ? '↺' : '×';
        rm.title = cat.id === 'body' ? '恢复默认身体' : '脱下';
        rm.setAttribute('aria-label', rm.title);
        rm.onclick = () => onUnwear(cat.id);
        row.append(rm);
      }
      frag.append(row);
    }
    wornList.append(frag);
  }

  // 工具栏
  const panel = $('.wardrobe');
  $('#btnTools').onclick = (e) => {
    const collapsed = $('#stageTools').classList.toggle('is-collapsed');
    e.currentTarget.textContent = collapsed ? '▸' : '▾';
    e.currentTarget.setAttribute('aria-expanded', String(!collapsed));
  };
  $('#btnHidePanel').onclick = () => {
    panel.classList.add('is-hidden');
    stageBody.classList.add('is-panel-hidden');
    $('#btnShowPanel').classList.add('is-visible');
  };
  $('#btnShowPanel').onclick = () => {
    panel.classList.remove('is-hidden');
    stageBody.classList.remove('is-panel-hidden');
    $('#btnShowPanel').classList.remove('is-visible');
  };

  const total = [...itemsOf.values()].reduce((n, l) => n + l.filter((i) => !i.none).length, 0);
  $('#itemCount').textContent = total;
  renderGrid();
  renderWorn();

  return {
    setWorn,
    setLoading(on) { $('.viewport-loading').classList.toggle('is-loading', on); },
    setError(msg) {
      const box = $('.viewport-loading');
      box.classList.add('is-loading', 'is-error');
      $('.loading-text').textContent = msg;
    },
    setEnv(id, label) { $('#envLabel').textContent = label; $('#btnEnv').className = `tool-btn tool-btn--env is-${id}`; },
    setEnvLabel(label) { $('#envLabel').textContent = label; },
    setFps(v) { $('#fpsLabel').textContent = v == null ? '休眠' : v; },
    setSpin(on) {
      const btn = $('#btnSpin');
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    },
    setMute(on) {
      const btn = $('#btnMute');
      btn.textContent = on ? '🔇' : '🔊';
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
      btn.title = on ? '已静音（点击开启音效）' : '音效开关';
    },
    setLightOpen(on) {
      const btn = $('#btnLight');
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    },
    setQuality(tier) {
      const btn = $('#btnQuality');
      if (!btn || !tier) return;
      btn.textContent = `画质 ${tier.label}`;
      btn.className = `tool-btn tool-btn--label tool-btn--quality is-${tier.id}`;
      btn.title = `当前画质：${tier.label}（${tier.desc}），点击切换`;
      btn.setAttribute('aria-label', btn.title);
    },
    bind(id, fn) { $('#' + id).addEventListener('click', fn); },
    toggleAspect(force) {
      const portrait = force === undefined
        ? $('.stage').classList.toggle('stage--portrait')
        : $('.stage').classList.toggle('stage--portrait', force);
      const btn = $('#btnAspect');
      btn.classList.toggle('is-active', portrait);
      btn.setAttribute('aria-pressed', String(portrait));
      return portrait;
    },
  };
}
