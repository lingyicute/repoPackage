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

function makeMatches(q) {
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
  let renderedCategory = null;

  const keyOf = (item) => `${item.type}:${item.id}`;

  // 网格按钮离开 DOM 后仍会复用；已穿行移除时则不再重试。
  const failedIcons = new Map();
  function iconImg(name, fallback, lazy = false) {
    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.decoding = 'async';
    if (lazy) img.loading = 'lazy';
    img.onerror = () => {
      if (failedIcons.has(img) || (!lazy && !img.isConnected)) return;
      failedIcons.set(img, fallback(img));
    };
    img.src = iconUrl(name);
    return img;
  }
  globalThis.addEventListener('online', () => {
    for (const [img, restore] of failedIcons) {
      restore();
      img.src = img.src;
    }
    failedIcons.clear();
  });

  function getItemButton(item, cross = false) {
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
        btn.append(iconImg(item.icon, (img) => {
          const label = makeFallback(item);
          btn.classList.add('is-no-icon');
          img.hidden = true;
          btn.append(label);
          return () => {
            label.remove();
            img.hidden = false;
            btn.classList.remove('is-no-icon');
          };
        }, true));
      } else {
        btn.classList.add('is-no-icon');
        btn.append(makeFallback(item));
      }
      btnCache.set(key, btn);
    }
    if (cross && !btn._catTag) {
      const tag = document.createElement('span');
      tag.className = 'item-cat-tag';
      tag.textContent = CAT_LABEL.get(item.type) ?? item.type;
      btn.append(tag);
      btn._catTag = tag;
    } else if (!cross && btn._catTag) {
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
    btn.append(iconImg(cat.icon + '.webp', (img) => {
      img.style.visibility = 'hidden';
      return () => { img.style.visibility = ''; };
    }));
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

  // 同一关键词下切换分类只改变展示顺序，计数和网格共用一次筛选结果。
  let lastQuery = '';
  let results = itemsOf;
  function updateResults(q) {
    if (q === lastQuery) return false;
    const previous = results;
    // 末尾追加字符只会收窄匹配范围；退格或改写时再查完整目录。
    const candidates = q.startsWith(lastQuery) ? previous : itemsOf;
    let changed = !q || !lastQuery; // 进出搜索时，跨分类标签和「无」项会变化
    lastQuery = q;
    results = q ? new Map() : itemsOf;
    const matches = q && makeMatches(q);
    for (const [id, rec] of catCounts) {
      let count = rec.total;
      if (matches) {
        const list = (candidates.get(id) ?? []).filter((it) => !it.none && matches(it));
        results.set(id, list);
        count = list.length;
        const before = previous.get(id);
        // 数量相同也可能换了物品；分类内顺序始终与目录一致。
        if (!changed && (before.length !== count || list.some((item, i) => item !== before[i]))) changed = true;
        if (previous !== itemsOf && before.length === count) continue;
      }
      rec.badge.textContent = count;
      rec.btn.classList.toggle('is-empty', !!q && count === 0);
    }
    return changed;
  }

  // 物品网格
  function renderGrid() {
    const q = query.trim().toLowerCase();
    const changed = updateResults(q);
    if (!changed && renderedCategory === category) return;
    renderedCategory = category;
    cancelHover();

    const list = results.get(category) ?? [];
    shown.clear(); buttons.clear();
    grid.replaceChildren();
    grid.scrollTop = 0;

    const cross = [];
    if (q) {
      for (const cat of CATEGORIES) {
        if (cat.id !== category) cross.push(...results.get(cat.id));
      }
    }

    const appendCross = (frag, noteText) => {
      const note = document.createElement('p');
      note.className = 'grid-cross-note';
      note.textContent = noteText;
      frag.append(note);
      for (const item of cross) {
        const btn = getItemButton(item, true);
        const key = keyOf(item);
        frag.append(btn);
        shown.set(key, item);
        buttons.set(key, btn);
      }
    };

    if (list.length) {
      const realCount = q ? list.length + cross.length : catCounts.get(category).total;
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
    renderWorn(next);
    worn = next;
  }

  const itemOf = (e) => shown.get(e.target.closest('.item-btn')?.dataset.key);
  grid.addEventListener('click', (e) => { const it = itemOf(e); if (it) onPick(it); });

  let hoverTimer = 0;
  const cancelHover = () => clearTimeout(hoverTimer);
  const hover = (e) => {
    const it = itemOf(e);
    cancelHover();
    if (it) hoverTimer = setTimeout(() => onHover(it), HOVER_DELAY);
  };
  grid.addEventListener('pointerover', hover);
  grid.addEventListener('focusin', hover);
  grid.addEventListener('pointerleave', cancelHover);
  grid.addEventListener('focusout', cancelHover);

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

  function renderWorn(next) {
    wornList.querySelector('.worn-empty')?.remove();
    // 前 index 行已按分类排好，未变化的行留在原处，保留焦点和图标。
    let index = 0;
    for (const cat of CATEGORIES) {
      const prev = worn[cat.id], item = next[cat.id];
      if (item !== prev) {
        if (prev) {
          const row = wornList.children[index];
          if (failedIcons.size) failedIcons.delete(row.querySelector('img'));
          row.remove();
        }
        if (item) wornList.insertBefore(makeWornRow(cat, item), wornList.children[index] ?? null);
      }
      if (item) index++;
    }
    if (!index) wornList.innerHTML = '<div class="worn-empty">还没有穿上任何物品</div>';
  }

  function makeWornRow(cat, item) {
    const row = document.createElement('div');
    row.className = 'worn-item';
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    row.title = `定位到「${cat.label}」`;
    row.innerHTML = '<div class="worn-icon"></div><div class="worn-info"><span class="worn-cat"></span><span class="worn-name"></span></div>';
    const iconBox = row.querySelector('.worn-icon');
    if (item.icon) {
      iconBox.append(iconImg(item.icon, (img) => {
        const label = document.createTextNode(shortLabel(item).slice(0, 2));
        img.hidden = true;
        iconBox.append(label);
        return () => { label.remove(); img.hidden = false; };
      }));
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
    return row;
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
  renderWorn(worn);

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
