// Admin console client. Served inline (nonce'd) by pages.js. All DOM is built with textContent / setAttribute,
// never innerHTML, because names, song titles and lyrics come from players or from a third-party music library.
(() => {
  'use strict';
  const MUSICDB = 'https://musicdb.92li.uk';
  const BUFFER_KEY = 'sky_admin_outfit_buffer_v1';
  const THEME_KEY = 'sky_admin_theme_v1';
  const MODE_KEY = 'sky_admin_mode_v1';
  const SLOTS = ['body', 'wing', 'hair', 'mask', 'neck', 'feet', 'horn', 'face', 'prop', 'hat'];
  const SLOT_LABELS = {
    body: '裤子/身体', wing: '斗篷/翼', hair: '发型', mask: '面具', neck: '项链/围巾',
    feet: '鞋子', horn: '头饰/角', face: '脸饰', prop: '背饰/道具', hat: '帽子'
  };
  const HEIGHT_MIN = -3, HEIGHT_MAX = 3, SCALE_MIN = -5, SCALE_MAX = 3; // keep in sync with outfit.js
  const ONLINE_TIP = '玩家在线，下线后才能修改';

  const $ = id => document.getElementById(id);
  const store = {
    get (k) { try { return localStorage.getItem(k); } catch { return null; } },
    set (k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
    del (k) { try { localStorage.removeItem(k); } catch { /* ignore */ } }
  };
  function h (tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  }
  const fmt = n => (Number.isFinite(n) ? String(Math.round(n * 1000) / 1000) : '—');
  const show = (el, msg) => { el.textContent = msg || ''; el.hidden = !msg; };

  let snackTimer;
  function toast (msg) {
    const el = $('snackbar');
    el.textContent = String(msg || '');
    el.classList.add('show');
    clearTimeout(snackTimer);
    snackTimer = setTimeout(() => el.classList.remove('show'), 3600);
  }

  async function api (method, path, body) {
    let res;
    try {
      res = await fetch('/admin/api/' + path, {
        method, cache: 'no-store', credentials: 'same-origin',
        headers: method === 'GET' ? {} : { 'content-type': 'application/json' },
        body: method === 'GET' ? undefined : JSON.stringify(body ?? {})
      });
    } catch { throw new Error('网络错误，请检查连接后重试'); }
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(typeof data?.error === 'string' ? data.error
        : res.status === 401 ? '登录已失效，请刷新页面'
        : res.status === 429 ? '尝试过于频繁，请稍后再试' : '请求失败（HTTP ' + res.status + '）');
    }
    if (!data) throw new Error('服务器返回了无效响应');
    return data;
  }

  // ---------- Theme & mode ----------
  const root = document.documentElement;
  function setTheme (theme) {
    const t = ['sky', 'sakura', 'sage', 'amber'].includes(theme) ? theme : 'sky';
    root.dataset.theme = t;
    store.set(THEME_KEY, t);
    document.querySelectorAll('[data-palette]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.palette === t)));
  }
  function setMode (mode) {
    const m = ['auto', 'light', 'dark'].includes(mode) ? mode : 'auto';
    root.dataset.mode = m;
    store.set(MODE_KEY, m);
    $('modeLabel').textContent = m === 'auto' ? '自动' : m === 'dark' ? '深色' : '浅色';
  }
  setTheme(store.get(THEME_KEY) || 'sky');
  setMode(store.get(MODE_KEY) || 'auto');
  document.querySelectorAll('[data-palette]').forEach(b => b.addEventListener('click', () => setTheme(b.dataset.palette)));
  $('modeToggle').addEventListener('click', () => {
    const order = ['auto', 'dark', 'light'];
    setMode(order[(order.indexOf(root.dataset.mode) + 1) % order.length]);
  });

  // ---------- Tabs & dialogs ----------
  function switchTab (tab) {
    document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    document.querySelectorAll('.panel').forEach(p => { p.hidden = p.id !== 'panel-' + tab; });
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => $(b.dataset.close).close()));
  document.querySelectorAll('dialog').forEach(dlg => {
    // Close on a backdrop click, but not when a text selection merely ends there.
    let downOnBackdrop = false;
    dlg.addEventListener('mousedown', e => { downOnBackdrop = e.target === dlg; });
    dlg.addEventListener('click', e => { if (e.target === dlg && downOnBackdrop) dlg.close(); });
  });

  function openConfirm ({ title, body, okLabel = '确认', onConfirm }) {
    $('confirmTitle').textContent = title;
    $('confirmBody').textContent = body;
    const ok = $('confirmOkBtn');
    ok.textContent = okLabel;
    ok.disabled = false;
    ok.onclick = async () => {
      ok.disabled = true;
      try { await onConfirm(); $('confirmDialog').close(); } catch (e) { toast(e.message); } finally { ok.disabled = false; }
    };
    $('confirmDialog').showModal();
  }

  // ---------- State ----------
  let state = { users: [], friends: [] };
  let stateSig = '';
  let stateLoad = null;
  let stateAgain = false;
  const userById = id => state.users.find(u => u.id === id);

  function loadState () {
    // A request already in flight may predate the change just made: fetch once more after it.
    if (stateLoad) { stateAgain = true; return stateLoad; }
    stateLoad = (async () => {
      try {
        do {
          stateAgain = false;
          const next = await api('GET', 'state');
          const sig = JSON.stringify(next);
          if (sig === stateSig) continue;
          stateSig = sig;
          state = { users: next.users || [], friends: next.friends || [] };
          renderState();
        } while (stateAgain);
      } finally { stateLoad = null; }
    })();
    return stateLoad;
  }

  function chip (text, cls) { return h('span', { class: 'chip' + (cls ? ' ' + cls : '') }, text); }

  function userRow (u) {
    const locked = !!u.online;
    const act = (label, name, cls, disabled) => h('button', {
      class: 'btn btn-sm ' + cls, type: 'button', dataset: { act: name }, disabled, title: disabled ? ONLINE_TIP : null
    }, label);
    const chips = [
      u.online ? chip('● 在线', 'chip-online') : chip('离线'),
      u.hasOutfit ? chip('已同步装扮', 'chip-primary') : chip('装扮未同步'),
      u.hasOutfit ? chip('身高 ' + fmt(u.height) + ' · 体型 ' + fmt(u.scale)) : null,
      chip('好友 ' + Number(u.friendCount || 0))
    ];
    return h('div', { class: 'row', dataset: { uid: u.id } },
      h('div', { class: 'row-main' },
        h('div', { class: 'avatar' }, (Array.from(u.name)[0] || '?').toUpperCase(), u.online ? h('span', { class: 'avatar-dot', title: '在线' }) : null),
        h('div', { class: 'row-text' }, h('div', { class: 'row-name' }, u.name), h('div', { class: 'chips' }, chips))),
      h('div', { class: 'row-actions' },
        act('复制装扮', 'copy-outfit', 'btn-tonal', false),
        act('粘贴恢复', 'paste-outfit', 'btn-outlined', locked),
        act('身高体型', 'body', 'btn-outlined', locked),
        act('改密码', 'password', 'btn-text', false),
        act('删除', 'delete-user', 'btn-danger-text', false)));
  }

  function renderState () {
    const { users, friends } = state;
    const nameOf = Object.fromEntries(users.map(u => [u.id, u.name]));
    const online = users.filter(u => u.online).length;
    $('topOnlineChip').textContent = '在线 ' + online;
    $('statTotalUsers').textContent = String(users.length);
    $('statOnlineUsers').textContent = String(online);
    $('statSavedOutfits').textContent = String(users.filter(u => u.hasOutfit).length);
    $('friendsCountSub').textContent = '共 ' + friends.length + ' 对';

    const q = $('userSearch').value.trim().toLowerCase();
    const list = q ? users.filter(u => u.name.toLowerCase().includes(q)) : users;
    $('usersList').replaceChildren(...(list.length ? list.map(userRow)
      : [h('div', { class: 'empty' }, users.length ? '没有匹配的玩家' : '还没有玩家账号，请先在上方创建')]));

    for (const sel of [$('friendA'), $('friendB')]) {
      const prev = sel.value;
      sel.replaceChildren(...users.map(u => h('option', { value: u.id }, u.name)));
      if (users.some(u => u.id === prev)) sel.value = prev;
    }
    if (users.length > 1 && $('friendA').value === $('friendB').value) {
      $('friendB').value = (users.find(u => u.id !== $('friendA').value) || users[0]).id;
    }
    updateFriendBtn();

    $('friendsList').replaceChildren(...(friends.length ? friends.map(([a, b]) =>
      h('div', { class: 'row', dataset: { fa: a, fb: b } },
        h('div', { class: 'friend-pair' }, nameOf[a] || a, h('span', { class: 'sep' }, '↔'), nameOf[b] || b),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn btn-outlined btn-sm', type: 'button', dataset: { act: 'unfriend' } }, '解除好友'))))
      : [h('div', { class: 'empty' }, '暂无好友关系')]));

    refreshOutfitGate();
    refreshBodyGate();
  }

  function updateFriendBtn () {
    $('friendBtn').disabled = state.users.length < 2 || !$('friendA').value || $('friendA').value === $('friendB').value;
  }
  $('friendA').addEventListener('change', updateFriendBtn);
  $('friendB').addEventListener('change', updateFriendBtn);
  $('userSearch').addEventListener('input', renderState);

  $('createUserForm').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('createUserBtn');
    btn.disabled = true;
    try {
      await api('POST', 'user', { name: $('newUserName').value.trim(), password: $('newUserPass').value });
      $('createUserForm').reset();
      await loadState();
      toast('账号已创建');
    } catch (err) { toast(err.message); } finally { btn.disabled = false; }
  });

  $('friendForm').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await api('POST', 'friend', { a: $('friendA').value, b: $('friendB').value });
      await loadState();
      toast('已建立好友关系');
    } catch (err) { toast(err.message); }
  });
  $('friendsList').addEventListener('click', e => {
    const btn = e.target.closest('[data-act="unfriend"]');
    const row = btn && btn.closest('[data-fa]');
    if (!row) return;
    const { fa: a, fb: b } = row.dataset;
    openConfirm({
      title: '解除好友关系', body: '确定要解除这两位玩家的好友关系吗？', okLabel: '解除',
      onConfirm: async () => { await api('DELETE', 'friend', { a, b }); await loadState(); toast('已解除好友关系'); }
    });
  });

  // ---------- Outfit buffer / copy / restore ----------
  const getBuffer = () => { try { const raw = store.get(BUFFER_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; } };
  function renderBuffer () {
    const buf = getBuffer();
    $('outfitBufferBanner').hidden = !(buf && buf.outfit);
    if (!buf || !buf.outfit) return;
    const when = buf.copiedAt ? new Date(buf.copiedAt).toLocaleString() : '刚刚';
    $('outfitBufferDesc').textContent = '来源：' + (buf.sourceName || '未知玩家') + (buf.saved === false ? '（默认装扮）' : '') + ' · 复制于 ' + when;
  }
  async function writeClipboard (text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
    }
    const ta = h('textarea', { 'aria-hidden': 'true', tabindex: '-1' });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove();
    return ok;
  }

  const inBounds = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
  const validHeight = v => inBounds(v, HEIGHT_MIN, HEIGHT_MAX);
  const validScale = v => inBounds(v, SCALE_MIN, SCALE_MAX);
  const validBody = (k, v) => (k === 'height' ? validHeight(v) : validScale(v));
  function parseOutfitText (text) {
    if (!text.trim()) return { ok: false, error: '请先粘贴或填入装扮定义 JSON' };
    let parsed;
    try { parsed = JSON.parse(text); } catch { return { ok: false, error: 'JSON 语法无效，请检查括号与引号' }; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, error: '顶层必须是 JSON 对象' };
    const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
    const outfit = isObj(parsed.outfit) ? parsed.outfit : isObj(parsed.set_outfit) ? parsed.set_outfit : parsed;
    for (const slot of SLOTS) {
      if (!isObj(outfit[slot]) || !Number.isInteger(outfit[slot].id)) return { ok: false, error: '缺少合法槽位：' + slot + '（需要完整 10 槽装扮）' };
    }
    if (outfit.height != null && !validHeight(outfit.height)) return { ok: false, error: '身高必须是 -3 到 3 之间的数字' };
    if (outfit.scale != null && !validScale(outfit.scale)) return { ok: false, error: '体型必须是 -5 到 3 之间的数字' };
    return { ok: true, outfit, sourceName: typeof parsed.sourceName === 'string' ? parsed.sourceName : '' };
  }

  let outfitTarget = null; // { id, name } or null when only viewing the buffer
  let outfitBusy = false;
  function refreshOutfitGate () {
    if (!$('outfitDialog').open) return;
    const u = outfitTarget && userById(outfitTarget.id);
    const online = !!(u && u.online);
    show($('outfitWarn'), !outfitTarget ? '' : !u ? '该玩家已不存在。' : online ? '「' + u.name + '」当前在线，等对方下线后才能修改装扮。' : '');
    $('resetOutfitBtn').disabled = !u || online || outfitBusy;
    renderOutfitPreview();
  }
  function renderOutfitPreview () {
    const box = $('outfitPreviewBox');
    const info = parseOutfitText($('outfitJsonInput').value);
    const u = outfitTarget && userById(outfitTarget.id);
    $('applyOutfitBtn').disabled = !info.ok || !u || u.online || outfitBusy;
    if (!info.ok) { box.replaceChildren(h('span', { class: 'chip chip-error' }, info.error)); return; }
    const o = info.outfit;
    const meta = '身高 ' + fmt(Number(o.height || 0)) + ' · 体型 ' + fmt(Number(o.scale || 0)) + ' · 声音 ' + Number(o.voice || 0) + ' · 站姿 ' + Number(o.attitude || 0);
    box.replaceChildren(
      h('div', { class: 'preview-head' },
        h('span', { class: 'chip chip-online' }, '✓ 装扮定义有效' + (info.sourceName ? ' · 来自 ' + info.sourceName : '')),
        h('span', { class: 'sub' }, meta)),
      h('div', { class: 'slot-grid' }, SLOTS.map(s => h('div', { class: 'slot-chip' }, h('b', {}, SLOT_LABELS[s]), 'ID ' + o[s].id))));
  }
  function openOutfitDialog (target, text) {
    outfitTarget = target;
    outfitBusy = false;
    show($('outfitError'), '');
    $('outfitDlgTitle').textContent = target ? '恢复装扮 → ' + target.name : '暂存装扮';
    $('outfitDlgSub').textContent = target
      ? '粘贴先前复制的装扮定义并应用到该玩家，在线好友的星盘雕像会同步刷新。'
      : '当前浏览器暂存的装扮定义。要应用它，请在玩家列表中点「粘贴恢复」。';
    $('applyOutfitBtn').hidden = !target;
    $('resetOutfitBtn').hidden = !target;
    $('outfitJsonInput').value = text;
    $('useBufferBtn').disabled = !getBuffer();
    $('outfitDialog').showModal();
    refreshOutfitGate();
  }

  $('usersList').addEventListener('click', async e => {
    const btn = e.target.closest('[data-act]');
    const row = btn && btn.closest('[data-uid]');
    const u = row && userById(row.dataset.uid);
    if (!u || btn.disabled) return;
    const act = btn.dataset.act;
    if (act === 'copy-outfit') {
      try {
        const res = await api('GET', 'outfit?id=' + encodeURIComponent(u.id));
        const bundle = { format: 'sky-outfit-v1', sourceId: res.id, sourceName: res.name, saved: res.saved, copiedAt: new Date().toISOString(), outfit: res.outfit };
        const text = JSON.stringify(bundle, null, 2);
        store.set(BUFFER_KEY, JSON.stringify(bundle));
        renderBuffer();
        toast((await writeClipboard(text))
          ? (res.saved ? '已复制「' + res.name + '」的装扮并暂存' : '该玩家尚未同步装扮，已复制默认装扮并暂存')
          : '已暂存「' + res.name + '」的装扮（系统剪贴板不可用，可在粘贴弹窗中查看）');
      } catch (err) { toast(err.message); }
    } else if (act === 'paste-outfit') {
      const buf = getBuffer();
      openOutfitDialog({ id: u.id, name: u.name }, buf ? JSON.stringify(buf, null, 2) : '');
    } else if (act === 'body') {
      openBody(u.id);
    } else if (act === 'password') {
      pwTarget = { id: u.id, name: u.name };
      $('pwDialogTarget').textContent = '目标玩家：' + u.name;
      $('pwInput').value = '';
      show($('pwError'), '');
      $('pwDialog').showModal();
    } else if (act === 'delete-user') {
      openConfirm({
        title: '删除玩家账号', okLabel: '删除账号',
        body: '确定要永久删除「' + u.name + '」及其好友关系和装扮存档吗？此操作不可撤销。',
        onConfirm: async () => { await api('DELETE', 'user', { id: u.id }); await loadState(); toast('已删除玩家 ' + u.name); }
      });
    }
  });

  $('viewBufferBtn').addEventListener('click', () => {
    const buf = getBuffer();
    if (buf) openOutfitDialog(null, JSON.stringify(buf, null, 2));
  });
  $('clearBufferBtn').addEventListener('click', () => { store.del(BUFFER_KEY); renderBuffer(); toast('已清空暂存装扮'); });
  $('outfitJsonInput').addEventListener('input', renderOutfitPreview);
  $('useBufferBtn').addEventListener('click', () => {
    const buf = getBuffer();
    if (!buf) return toast('暂存槽为空');
    $('outfitJsonInput').value = JSON.stringify(buf, null, 2);
    renderOutfitPreview();
  });
  $('readClipBtn').addEventListener('click', async () => {
    if (!navigator.clipboard || !navigator.clipboard.readText) return toast('当前环境不支持读取剪贴板，请直接粘贴到文本框');
    try { $('outfitJsonInput').value = await navigator.clipboard.readText(); renderOutfitPreview(); } catch { toast('剪贴板读取被拒绝，请手动粘贴'); }
  });
  $('importOutfitFile').addEventListener('change', async e => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 32768) return toast('文件过大（超过 32 KiB）');
    try { $('outfitJsonInput').value = await file.text(); renderOutfitPreview(); } catch { toast('读取文件失败'); }
  });
  $('downloadOutfitBtn').addEventListener('click', () => {
    const info = parseOutfitText($('outfitJsonInput').value);
    if (!info.ok) return toast(info.error);
    const a = h('a', { download: 'sky-outfit-' + (info.sourceName || 'export').replace(/[^\w.-]+/g, '_') + '.json' });
    a.href = URL.createObjectURL(new Blob([$('outfitJsonInput').value], { type: 'application/json' }));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('applyOutfitBtn').addEventListener('click', async () => {
    if (!outfitTarget) return;
    const info = parseOutfitText($('outfitJsonInput').value);
    if (!info.ok) return show($('outfitError'), info.error);
    outfitBusy = true; show($('outfitError'), ''); refreshOutfitGate();
    try {
      await api('POST', 'outfit', { id: outfitTarget.id, outfit: info.outfit });
      $('outfitDialog').close();
      toast('已恢复「' + outfitTarget.name + '」的装扮');
      await loadState();
    } catch (err) { show($('outfitError'), err.message); } finally { outfitBusy = false; refreshOutfitGate(); }
  });
  $('resetOutfitBtn').addEventListener('click', () => {
    const target = outfitTarget;
    if (!target) return;
    openConfirm({
      title: '重置装扮', okLabel: '重置',
      body: '「' + target.name + '」的已同步装扮将被清除，其客户端下次登录时会重新上传装扮。',
      onConfirm: async () => {
        await api('DELETE', 'outfit', { id: target.id });
        $('outfitDialog').close();
        await loadState();
        toast('已重置「' + target.name + '」的装扮');
      }
    });
  });

  // ---------- Height & body shape ----------
  let bodyCtx = null; // { id, name, loaded, orig: {height, scale} }
  let bodyBusy = false;
  const bodyVal = id => ($(id).value.trim() === '' ? NaN : Number($(id).value));
  function setBodyInputs (v) {
    for (const k of ['height', 'scale']) { $(k + 'Range').value = v[k]; $(k + 'Num').value = fmt(v[k]); }
    refreshBodyGate();
  }
  function refreshBodyGate () {
    if (!bodyCtx || !$('bodyDialog').open) return;
    const u = userById(bodyCtx.id);
    const online = !!(u && u.online);
    const valid = validHeight(bodyVal('heightNum')) && validScale(bodyVal('scaleNum'));
    const rangeMsg = '身高须在 -3 ~ 3 之间，体型须在 -5 ~ 3 之间';
    show($('bodyWarn'), !u ? '该玩家已不存在。'
      : online ? '「' + u.name + '」当前在线，等对方下线后才能修改身高和体型。' : '');
    $('bodySaveBtn').disabled = !(u && !online && bodyCtx.loaded && valid) || bodyBusy;
    if (bodyCtx.loaded && !valid) show($('bodyError'), rangeMsg);
    else if ($('bodyError').textContent === rangeMsg) show($('bodyError'), '');
  }
  async function openBody (id) {
    const u = userById(id);
    if (!u) return;
    bodyCtx = { id, name: u.name, loaded: false, orig: { height: 0, scale: 0 } };
    bodyBusy = false;
    $('bodyDlgTitle').textContent = '身高与体型 → ' + u.name;
    $('bodyDlgSub').textContent = '正在读取当前数值…';
    show($('bodyError'), '');
    setBodyInputs({ height: 0, scale: 0 });
    $('bodyDialog').showModal();
    refreshBodyGate();
    try {
      const res = await api('GET', 'outfit?id=' + encodeURIComponent(id));
      if (!bodyCtx || bodyCtx.id !== id) return;
      bodyCtx.loaded = true;
      bodyCtx.orig = { height: Number(res.outfit.height) || 0, scale: Number(res.outfit.scale) || 0 };
      $('bodyDlgSub').textContent = res.saved
        ? '拖动滑块或直接输入数值。保存后在线好友的星盘雕像会同步刷新。'
        : '该玩家尚未同步装扮，保存后将同时初始化默认装扮并在下次登录时生效。';
      setBodyInputs(bodyCtx.orig);
    } catch (err) {
      $('bodyDlgSub').textContent = '';
      show($('bodyError'), err.message);
    }
  }
  for (const k of ['height', 'scale']) {
    $(k + 'Range').addEventListener('input', () => { $(k + 'Num').value = fmt(Number($(k + 'Range').value)); refreshBodyGate(); });
    $(k + 'Num').addEventListener('input', () => {
      const v = bodyVal(k + 'Num');
      if (validBody(k, v)) $(k + 'Range').value = v;
      refreshBodyGate();
    });
  }
  $('heightPresets').addEventListener('click', e => {
    const b = e.target.closest('[data-height]');
    if (!b) return;
    $('heightRange').value = b.dataset.height;
    $('heightNum').value = b.dataset.height;
    refreshBodyGate();
  });
  $('scalePresets').addEventListener('click', e => {
    const b = e.target.closest('[data-scale]');
    if (!b) return;
    $('scaleRange').value = b.dataset.scale;
    $('scaleNum').value = b.dataset.scale;
    refreshBodyGate();
  });
  $('bodyRevertBtn').addEventListener('click', () => { if (bodyCtx && bodyCtx.loaded) setBodyInputs(bodyCtx.orig); });
  $('bodySaveBtn').addEventListener('click', async () => {
    if (!bodyCtx) return;
    const ctx = bodyCtx;
    bodyBusy = true; show($('bodyError'), ''); refreshBodyGate();
    try {
      await api('POST', 'body', { id: ctx.id, height: bodyVal('heightNum'), scale: bodyVal('scaleNum') });
      $('bodyDialog').close();
      toast('已更新「' + ctx.name + '」的身高与体型');
      await loadState();
    } catch (err) { show($('bodyError'), err.message); } finally { bodyBusy = false; refreshBodyGate(); }
  });
  $('bodyDialog').addEventListener('close', () => { bodyCtx = null; });
  $('outfitDialog').addEventListener('close', () => { outfitTarget = null; });

  // ---------- Password ----------
  let pwTarget = null;
  $('pwSaveBtn').addEventListener('click', async () => {
    if (!pwTarget) return;
    const pw = $('pwInput').value;
    if (pw.length < 8 || pw.length > 128) return show($('pwError'), '密码需要 8–128 位');
    $('pwSaveBtn').disabled = true;
    try {
      await api('POST', 'password', { id: pwTarget.id, password: pw });
      $('pwDialog').close();
      toast('已修改「' + pwTarget.name + '」的密码并吊销旧会话');
      await loadState();
    } catch (err) { show($('pwError'), err.message); } finally { $('pwSaveBtn').disabled = false; }
  });
  $('pwInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('pwSaveBtn').click(); } });
  $('pwDialog').addEventListener('close', () => { $('pwInput').value = ''; });

  // ---------- Radio ----------
  let radioState = {};
  function renderRadio (r) {
    radioState = r || {};
    const phase = radioState.phase || '空闲';
    const track = radioState.title ? (radioState.artist ? radioState.title + ' - ' + radioState.artist : radioState.title) : '';
    const total = Number(radioState.total) || 0;
    $('radioPhaseTitle').textContent = '电台广播 · ' + phase + (track ? '（' + track + '）' : '');
    $('radioPhaseSub').textContent = total
      ? '就绪 ' + radioState.ready + '/' + total + ' · 结束 ' + radioState.done + '/' + total : '当前没有进行中的广播';
    $('topRadioChip').textContent = '广播：' + phase + (total ? ' ' + radioState.ready + '/' + total : '');
    $('stopRadioBtn').disabled = !total;
    $('radioProgress').style.width = (total ? Math.round(((phase === '播放中' ? total : Number(radioState.ready) || 0) / total) * 100) : 0) + '%';
    $('playLibSongBtn').textContent = total ? '停止当前并切换广播' : '立即点歌广播';
  }
  async function refreshRadio () {
    try { renderRadio(await api('GET', 'radio')); } catch { $('topRadioChip').textContent = '广播：状态异常'; }
  }
  $('stopRadioBtn').addEventListener('click', async () => {
    try { renderRadio(await api('DELETE', 'radio', {})); toast('已停止广播'); } catch (err) { toast(err.message); }
  });

  let catalog = [];
  let visibleLimit = 60;
  let selectedDir = null;
  let selectedSong = null;
  const enc = new TextEncoder();

  function safeRelUrl (dir, rel) {
    if (typeof rel !== 'string' || !rel.trim()) return null;
    const cleaned = rel.trim();
    if (cleaned.startsWith('/') || cleaned.includes('\\') || /[\x00-\x1f\x7f]/.test(cleaned)) return null;
    const segs = cleaned.split('/');
    if (segs.some(s => !s || s === '.' || s === '..')) return null;
    try {
      const u = new URL(MUSICDB + '/' + encodeURIComponent(dir) + '/' + segs.map(encodeURIComponent).join('/'));
      return u.origin === MUSICDB ? u.href : null;
    } catch { return null; }
  }
  function trimLrc (text, maxBytes = 49152) {
    if (enc.encode(text).length <= maxBytes) return { text, trimmed: false };
    let out = '';
    for (const line of text.split(/\r?\n/)) {
      const next = out ? out + '\n' + line : line;
      if (enc.encode(next).length > maxBytes) break;
      out = next;
    }
    return { text: out, trimmed: true };
  }

  function renderSongList () {
    const q = $('libSearch').value.trim().toLowerCase();
    $('clearSearchBtn').hidden = !q;
    const filtered = q ? catalog.filter(i => i.lower.includes(q)) : catalog;
    const slice = filtered.slice(0, visibleLimit);
    $('songList').replaceChildren(...(!catalog.length ? [h('div', { class: 'empty' }, '曲库暂无数据')]
      : !slice.length ? [h('div', { class: 'empty' }, '没有找到匹配的歌曲')]
      : slice.map(item => {
        const i = item.dir.lastIndexOf('-');
        return h('button', { class: 'song-item', type: 'button', role: 'option', dataset: { dir: item.dir }, 'aria-current': String(selectedDir === item.dir) },
          h('span', { class: 'song-name' }, i > 0 ? item.dir.slice(0, i) : item.dir),
          h('span', { class: 'song-artist' }, i > 0 ? item.dir.slice(i + 1) : ''));
      })));
    $('libPageInfo').textContent = filtered.length ? '显示 ' + slice.length + ' / ' + filtered.length + ' 首' : '0 首';
    $('showMoreBtn').hidden = slice.length >= filtered.length;
  }

  async function loadLibrary () {
    $('reloadLibBtn').disabled = true;
    show($('libError'), '');
    $('libCountChip').textContent = '加载中…';
    try {
      const res = await fetch(MUSICDB + '/list.txt', { cache: 'no-cache', signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      catalog = (await res.text()).split(/\r?\n/).map(s => s.trim())
        .filter(s => s && s.length <= 200 && !/[\x00-\x1f\x7f]/.test(s)).map(dir => ({ dir, lower: dir.toLowerCase() }));
      visibleLimit = 60;
      $('libCountChip').textContent = catalog.length + ' 首';
      renderSongList();
    } catch (err) {
      $('libCountChip').textContent = '加载失败';
      show($('libError'), '曲库加载失败（' + (err.message || '网络错误') + '）。可点「刷新曲库」重试，或使用下方的直链广播。');
    } finally { $('reloadLibBtn').disabled = false; }
  }

  function setCover (title, url) {
    const wrap = $('songCoverWrap');
    const icon = () => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'ic'); svg.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', '#i-music'); svg.append(use);
      wrap.replaceChildren(svg);
    };
    if (!url) return icon();
    const img = h('img', { alt: title, referrerpolicy: 'no-referrer', src: url });
    img.addEventListener('error', icon, { once: true });
    wrap.replaceChildren(img);
  }

  async function selectSong (dir) {
    selectedDir = dir;
    selectedSong = null;
    renderSongList();
    $('songEmptyHint').textContent = '正在读取歌曲信息与歌词…';
    $('songEmptyHint').hidden = false;
    $('songMetaBox').hidden = true;
    try {
      const base = MUSICDB + '/' + encodeURIComponent(dir);
      const infoRes = await fetch(base + '/info.json', { signal: AbortSignal.timeout(20000) });
      if (!infoRes.ok) throw new Error('info.json 获取失败（HTTP ' + infoRes.status + '）');
      const info = await infoRes.json();
      const audioFile = info && info.files && info.files.audio;
      const audioUrl = safeRelUrl(dir, audioFile);
      if (!audioUrl) throw new Error('info.json 中缺少合法的 files.audio');
      let lrc = '', lrcNote = '无歌词';
      try {
        const lrcRes = await fetch(base + '/lyric.lrc', { signal: AbortSignal.timeout(20000) });
        if (lrcRes.ok) {
          const fitted = trimLrc(new TextDecoder('utf-8', { fatal: true }).decode(await lrcRes.arrayBuffer()));
          lrc = fitted.text;
          const kb = (enc.encode(lrc).length / 1024).toFixed(1);
          lrcNote = fitted.trimmed ? '歌词已截断至 ' + kb + ' KiB' : '歌词 ' + kb + ' KiB';
        }
      } catch { lrc = ''; lrcNote = '歌词解码失败，已跳过'; }
      if (selectedDir !== dir) return;
      const title = String(info.title || dir).slice(0, 200);
      const author = String(info.author || '').slice(0, 200);
      const duration = Number(info.duration) || 0;
      selectedSong = { dir, title, author, audioUrl, lrc };
      $('songEmptyHint').hidden = true;
      $('songMetaBox').hidden = false;
      $('songTitle').textContent = title;
      $('songAuthor').textContent = author || dir;
      $('songAudioFile').textContent = String(audioFile);
      $('songDuration').textContent = duration > 0 ? Math.floor(duration / 60) + ':' + String(Math.floor(duration % 60)).padStart(2, '0') : '未知时长';
      $('songLrcStat').textContent = lrcNote;
      setCover(title, safeRelUrl(dir, info.files.cover));
      const audio = $('songPreviewAudio');
      audio.pause();
      audio.src = audioUrl;
      $('songLrcPreview').textContent = lrc || '（暂无歌词）';
      $('songLrcPreview').hidden = !lrc;
    } catch (err) {
      if (selectedDir !== dir) return;
      $('songEmptyHint').hidden = false;
      $('songEmptyHint').textContent = '加载失败：' + err.message;
      toast(err.message);
    }
  }
  $('songList').addEventListener('click', e => { const i = e.target.closest('[data-dir]'); if (i) selectSong(i.dataset.dir); });
  $('libSearch').addEventListener('input', () => { visibleLimit = 60; renderSongList(); });
  $('clearSearchBtn').addEventListener('click', () => { $('libSearch').value = ''; visibleLimit = 60; renderSongList(); $('libSearch').focus(); });
  $('showMoreBtn').addEventListener('click', () => { visibleLimit += 80; renderSongList(); });
  $('reloadLibBtn').addEventListener('click', loadLibrary);

  async function publish ({ url, lrc, title, artist, switchIfActive }) {
    const payload = { url, lrc, title, artist };
    if (enc.encode(JSON.stringify(payload)).length > 65000) throw new Error('请求体超过 64 KiB 上限，请缩短直链或歌词');
    if (switchIfActive && radioState.total) await api('DELETE', 'radio', {});
    renderRadio(await api('POST', 'radio', payload));
  }
  $('playLibSongBtn').addEventListener('click', async () => {
    const s = selectedSong;
    if (!s) return;
    $('playLibSongBtn').disabled = true;
    try { await publish({ url: s.audioUrl, lrc: s.lrc, title: s.title, artist: s.author, switchIfActive: true }); toast('已发布广播：' + s.title); }
    catch (err) { toast(err.message); } finally { $('playLibSongBtn').disabled = false; }
  });
  $('fillFormBtn').addEventListener('click', () => {
    const s = selectedSong;
    if (!s) return;
    $('songUrl').value = s.audioUrl;
    $('lyricsText').value = s.lrc;
    $('customTitle').value = s.author ? s.title + ' - ' + s.author : s.title;
    toast('已填入自定义表单');
  });
  $('lyricsFile').addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    try {
      if (f.size > 49152) throw new Error('LRC 文件超过 48 KiB');
      $('lyricsText').value = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer());
      toast('已加载本地 LRC 歌词');
    } catch (err) { toast(err.message || 'LRC 文件必须是有效的 UTF-8'); }
  });
  $('radioForm').addEventListener('submit', async e => {
    e.preventDefault();
    $('publishManualBtn').disabled = true;
    try {
      const lrc = $('lyricsText').value;
      if (enc.encode(lrc).length > 49152) throw new Error('歌词超过 48 KiB 上限');
      await publish({ url: $('songUrl').value.trim(), lrc, title: $('customTitle').value.trim(), artist: '', switchIfActive: false });
      toast('已发布自定义广播');
    } catch (err) { toast(err.message); } finally { $('publishManualBtn').disabled = false; }
  });
  $('clearManualBtn').addEventListener('click', () => {
    $('radioForm').reset();
  });

  // ---------- Init ----------
  renderBuffer();
  renderRadio({});
  refreshRadio();
  setInterval(() => { if (!document.hidden) refreshRadio(); }, 2000);
  loadState().catch(e => toast(e.message));
  setInterval(() => { if (!document.hidden) loadState().catch(() => {}); }, 5000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshRadio(); loadState().catch(() => {}); } });
  loadLibrary();
})();
