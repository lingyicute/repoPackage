const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
let script = scripts[scripts.length - 1][1];
script = script.replace(
  /\binit\(\);\s*\}\)\(\);\s*$/,
  'globalThis.core = { MODES, DIFF_ORDER, ALL_MODES, INF, isEdgeCell, hexNeighborsTable, endlessSpec, getModeSpec, bfsFromEdges, catPocketSize, openDegree, generateBoard, createStateFromBoard, shortestPrefixes, chooseCatMove, computeHint, applyPlayerMove, undoPlayerMove, restoreHistory, endlessReward, mulberry32 };\n})();'
);
assert.ok(script.includes('globalThis.core'), '未能定位 init() 结尾以导出核心函数');

const context = vm.createContext({
  performance,
  document: { querySelector: () => null, querySelectorAll: () => [] },
  localStorage: { getItem: () => null, setItem: () => {} },
  window: {},
  navigator: {}
});
vm.runInContext(script, context);
const core = context.core;

test('奇偶行六边形邻接表对称且内部格必有 6 个邻居', () => {
  for (const n of [9, 11, 13]) {
    const nb = core.hexNeighborsTable(n);
    assert.equal(nb.length, n * n);
    for (let u = 0; u < n * n; u++) {
      const r = (u / n) | 0, c = u % n;
      if (!core.isEdgeCell(r, c, n)) {
        assert.equal(nb[u].length, 6, `${n}×${n} 内部格 (${r},${c}) 应有 6 个邻居`);
      }
      assert.equal(new Set(nb[u]).size, nb[u].length, '邻居列表不应重复');
      for (const v of nb[u]) {
        assert.ok(nb[v].includes(u), `邻接关系不对称: ${u} -> ${v}`);
      }
    }
  }
});

test('BFS 逃生距离与封闭检测准确', () => {
  const n = 9;
  const empty = new Uint8Array(n * n);
  const res = core.bfsFromEdges(n, empty);
  const center = 4 * n + 4;
  assert.equal(res.dist[0], 0);
  assert.equal(res.dist[center], 4);
  assert.ok(res.ways[center] > 1);

  // 把中心小猫周围 6 格全部封死
  const blocked = new Uint8Array(n * n);
  for (const v of core.hexNeighborsTable(n)[center]) blocked[v] = 1;
  const sealed = core.bfsFromEdges(n, blocked);
  assert.ok(sealed.dist[center] >= core.INF);
  assert.equal(core.catPocketSize(n, blocked, center), 1);
});

test('四种难度与无尽模式棋盘生成合法且同一份种子结果一致', () => {
  assert.deepEqual(Array.from(core.DIFF_ORDER, k => core.MODES[k].n), [9, 11, 11, 13]);

  for (const mode of core.DIFF_ORDER) {
    for (let seed = 1; seed <= 40; seed++) {
      const b = core.generateBoard(mode, seed * 7919);
      const s = core.createStateFromBoard(b);
      assert.equal(s.cat, b.catStart);
      assert.equal(s.blocked[s.cat], 0);
      assert.equal(new Set(b.fixed).size, b.fixed.length);
      const { dist, ways } = core.bfsFromEdges(b.n, s.blocked);
      assert.ok(dist[s.cat] >= 3 && dist[s.cat] < core.INF, `${mode}#${seed} 初始距出口过近或已封闭`);
      assert.ok(ways[s.cat] >= 2, `${mode}#${seed} 逃生路径过少`);
      assert.ok(core.openDegree(b.n, s.blocked, s.cat) >= 3);
    }
  }

  const a = core.generateBoard('expert', 202604);
  const b = core.generateBoard('expert', 202604);
  assert.deepEqual(a.fixed, b.fixed);
  assert.equal(a.n, b.n);

  // 无尽模式关卡递增检查
  const lv1 = core.endlessSpec(1);
  const lv4 = core.endlessSpec(4);
  const lv10 = core.endlessSpec(10);
  assert.equal(lv1.n, 9);
  assert.equal(lv4.n, 11);
  assert.equal(lv10.n, 13);
  assert.ok(lv10.obstacles < lv1.obstacles);
});

test('小猫 AI 在出口旁必溜走，且绝不踏入封锁格', () => {
  const n = 9;
  const blocked = new Uint8Array(n * n);
  // 放在 (1, 4)，相邻有 (0, 3) 和 (0, 4) 两个边界格
  const nearEdge = 1 * n + 4;
  for (const ai of ['easy', 'medium', 'hard', 'expert']) {
    const move = core.chooseCatMove(n, blocked, nearEdge, ai, () => 0.5);
    assert.ok(move >= 0);
    assert.equal(blocked[move], 0);
    const mr = (move / n) | 0, mc = move % n;
    assert.ok(core.isEdgeCell(mr, mc, n), `${ai} AI 在边界旁应直接踏出院子`);
  }

  // 全部封死时返回 -1
  for (const v of core.hexNeighborsTable(n)[nearEdge]) blocked[v] = 1;
  assert.equal(core.chooseCatMove(n, blocked, nearEdge, 'expert'), -1);
});

test('玩家落子、胜负判定与撤销精确还原状态', () => {
  const board = core.generateBoard('medium', 4242);
  const state = core.createStateFromBoard(board);
  const initialSnap = JSON.stringify([state.cat, state.prevCat, state.moves, Array.from(state.blocked)]);

  // 不能点击小猫自身或初始路障
  assert.equal(core.applyPlayerMove(state, state.cat), null);
  if (board.fixed.length > 0) {
    assert.equal(core.applyPlayerMove(state, board.fixed[0]), null);
  }

  // 连续走 5 步再全部撤销
  const rnd = core.mulberry32(99);
  for (let step = 0; step < 5; step++) {
    if (state.over) break;
    const hint = core.computeHint(state);
    const res = core.applyPlayerMove(state, hint, rnd);
    assert.ok(res);
  }
  if (!state.over) {
    while (state.history.length) {
      assert.equal(core.undoPlayerMove(state), true);
    }
    assert.equal(
      JSON.stringify([state.cat, state.prevCat, state.moves, Array.from(state.blocked)]),
      initialSnap
    );
  }
});

test('提示器能在仅剩最后一个缺口时立即指出制胜一步', () => {
  const n = 9;
  const board = { mode: 'easy', level: 1, seed: 1, n, ai: 'medium', catStart: 4 * n + 4, fixed: [] };
  const state = core.createStateFromBoard(board);
  const neighbors = core.hexNeighborsTable(n)[state.cat];
  for (let i = 0; i < neighbors.length - 1; i++) {
    state.blocked[neighbors[i]] = 1;
  }
  const lastGap = neighbors[neighbors.length - 1];
  assert.equal(core.computeHint(state), lastGap);

  const res = core.applyPlayerMove(state, lastGap);
  assert.equal(res.result, 'win');
  assert.equal(state.over, true);
  assert.equal(state.won, true);
});

test('无尽模式积分随关卡提高且零外部网络请求', () => {
  assert.ok(core.endlessReward(3, 11, 12) > core.endlessReward(1, 9, 12));
  assert.ok(core.endlessReward(2, 11, 8) > core.endlessReward(2, 11, 20));
  const stripped = html
    .replace(/href=["']https:\/\/github\.com\/lingyicute["']/g, '')
    .replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '');
  assert.ok(!/https?:\/\//i.test(stripped), '页面不应包含外部资源请求');
  assert.ok(html.includes('data:font/woff2;base64,'), 'index.html 应内嵌 Nebulove base64 字体子集');
});

test('仅在切断最后一条逃生路线时提示封锁，撤销后可再次触发', () => {
  const n = 9;
  const s = core.createStateFromBoard({ n, ai: 'medium', catStart: 40, fixed: [] });
  // 只留下中央一行通向右边界的走廊。
  s.blocked.fill(1);
  s.blocked.fill(0, 39, 45);
  const seal = () => core.applyPlayerMove(s, 43, () => 0);
  const result = seal();
  assert.equal(result.result, 'continue');
  assert.equal(result.catDist, core.INF);
  assert.equal(result.sealedNow, true);
  assert.ok(core.undoPlayerMove(s));
  assert.equal(seal().sealedNow, true);
  assert.equal(core.applyPlayerMove(s, 44).sealedNow, false);
});

test('专家前瞻会考虑相邻格以外的最短路瓶颈', () => {
  const blocked = new Uint8Array(13 * 13);
  for (const idx of [18, 19, 21, 30, 31, 91, 110]) blocked[idx] = 1;
  const original = blocked.slice();
  // 走到 71 后封 20，距出口变为 6 步；走到 83 后最坏也只需 5 步。
  const move = core.chooseCatMove(13, blocked, 84, 'expert', () => 0);
  assert.deepEqual(blocked, original);
  assert.equal(move, 83);
});

test('无尽通关后切换难度仍需确认，失败后可直接切换', () => {
  const ui = {};
  vm.runInNewContext(script.replace('globalThis.core =', `
    showDialog = options => { globalThis.dialog = options; };
    globalThis.switchMode = game => {
      G = game;
      guardAbandon(() => { globalThis.switched = true; });
    };
    globalThis.core =`), ui);
  const game = { mode: 'endless', endlessLevel: 1, state: { over: true, won: true, moves: 12 } };
  ui.switchMode(game);
  assert.ok(!ui.switched);
  ui.dialog.actions[1].fn();
  assert.ok(ui.switched);
  ui.switched = false;
  game.state.won = false;
  ui.switchMode(game);
  assert.ok(ui.switched);
});

test('弹窗与后台停留只扣除实际暂停时间，结算不丢最后不足一拍的用时', () => {
  let now = 0, tick, visibility;
  const classes = new Set();
  const el = {
    classList: { add: k => classes.add(k), remove: k => classes.delete(k), contains: k => classes.has(k) },
    appendChild() {}, focus() {}, setAttribute() {}, addEventListener() {}, dataset: {},
    querySelector: () => el
  };
  const document = {
    hidden: false, querySelector: () => el, createElement: () => ({ ...el }),
    addEventListener(type, fn) { if (type === 'visibilitychange') visibility = fn; }
  };
  const ui = { document, performance: { now: () => now }, setInterval: fn => { tick = fn; }, clearTimeout() {} };
  vm.runInNewContext(script.replace('globalThis.core =', `
    bindEvents();
    G = { mode: 'medium', state: { over: false, cat: 40, blocked: [] } };
    timerStarted = true;
    applyPlayerMove = s => { s.over = true; return null; };
    Object.assign(globalThis, { showDialog, closeDialog, handleHexClick, elapsed: () => elapsedMs });
    globalThis.core =`), ui);
  now = 240; ui.showDialog({});
  now = 250; tick();
  now = 260; ui.closeDialog();
  now = 500; tick();
  assert.equal(ui.elapsed(), 480);
  now = 520; document.hidden = true; visibility();
  now = 1520; document.hidden = false; visibility();
  now = 1650; ui.handleHexClick(41);
  now = 1750; tick();
  assert.equal(ui.elapsed(), 630);
});

test('围住小猫时仅在最后一步同时切断出口才标记新封锁', () => {
  for (const hadExit of [false, true]) {
    const s = core.createStateFromBoard({ n: 9, catStart: 40, fixed: [] });
    s.blocked.fill(1);
    s.blocked.fill(0, 40, hadExit ? 45 : 42);
    const result = core.applyPlayerMove(s, 41);
    assert.equal(result.result, 'win');
    assert.equal(result.sealedNow, hadExit);
  }
});

test('最短路前缀与后缀相乘得到的受阻路径数与逐格封锁重算一致', () => {
  const n = 13, start = 84;
  const nb = core.hexNeighborsTable(n);
  for (const seed of [1, 27, 93]) {
    const { blocked } = core.createStateFromBoard(core.generateBoard('expert', seed));
    const { dist, ways } = core.bfsFromEdges(n, blocked);
    const prefixes = core.shortestPrefixes(nb, dist, start);
    for (let i = 0; i < blocked.length; i++) {
      if (blocked[i] || i === start) continue;
      blocked[i] = 1;
      const post = core.bfsFromEdges(n, blocked);
      blocked[i] = 0;
      const remaining = post.dist[start] === dist[start] ? post.ways[start] : 0;
      assert.equal(ways[start] - (prefixes.get(i) || 0) * ways[i], remaining);
    }
  }
});

test('提示在多条最短路、绕路、封路和封闭口袋中选对格子且不改变棋盘', () => {
  for (const [open, expected] of [
    [null, 30],
    [[40, 39, 38, 37, 36, 41, 42, 43, 52, 53], 39],
    [[40, 39, 38, 37, 36, 41, 42, 43], 39],
    [[40, 39, 38, 37, 41, 42, 43, 52], 41]
  ]) {
    const blocked = new Uint8Array(81);
    if (open) {
      blocked.fill(1);
      for (const i of open) blocked[i] = 0;
    }
    const original = blocked.slice();
    assert.equal(core.computeHint({ n: 9, cat: 40, blocked }), expected);
    assert.deepEqual(blocked, original);
  }
});

test('静音断开已排程的旋律，再开启只接通新音效', () => {
  const buses = [];
  const ui = { window: { AudioContext: class {
    createGain() {
      const bus = { gain: {}, connect() { this.live = true; }, disconnect() { this.live = false; } };
      buses.push(bus);
      return bus;
    }
  } } };
  vm.runInNewContext(script.replace('globalThis.core =', `
    syncSoundUI = toast = () => {};
    sfxBlock = ensureAudio;
    ensureAudio();
    globalThis.toggle = toggleSound;
    globalThis.core =`), ui);
  assert.equal(buses[0].live, true);
  ui.toggle();
  assert.equal(buses[0].live, false);
  ui.toggle();
  assert.deepEqual(buses.map(b => b.live), [false, true]);
});

test('棋盘只保留一个 Tab 入口，并随方向键和直接聚焦更新', () => {
  const events = {};
  const cells = [];
  const el = {
    style: {}, dataset: {}, setAttribute() {}, appendChild() {}, replaceChildren() {},
    addEventListener(k, fn) { events[k] = fn; },
    querySelector: () => cells.find(c => c.tabIndex === 0)
  };
  const document = {
    querySelector: () => el, createDocumentFragment: () => el, addEventListener() {},
    createElement() {
      return { ...el, dataset: {}, closest() { return this; }, focus() {
        document.activeElement = this;
        events.focusin({ target: this, currentTarget: el });
      } };
    }
  };
  const ui = { document, cells, performance, setInterval() {} };
  vm.runInNewContext(script.replace('globalThis.core =', `
    bindEvents();
    G = { state: createStateFromBoard(generateBoard('expert', 42)) };
    syncBoardDOM = () => {};
    buildBoardDOM();
    cells.push(...hexEls);
    globalThis.core =`), ui);
  const stops = () => cells.filter(c => c.tabIndex === 0).map(c => c.dataset.idx);
  assert.deepEqual(stops(), ['84']);
  cells[84].focus();
  events.keydown({ key: 'ArrowDown', preventDefault() {} });
  assert.deepEqual(stops(), ['97']);
  cells[1].focus();
  assert.deepEqual(stops(), ['1']);
});

test('续局只恢复连续合法的撤销记录，允许在旧脚印上落子', () => {
  const board = core.generateBoard('medium', 42);
  const s = core.createStateFromBoard(board);
  core.applyPlayerMove(s, core.computeHint(s), () => 0);
  core.applyPlayerMove(s, s.prevCat, () => 0);
  const [first, last] = s.history;
  const before = s.blocked.slice();
  assert.deepEqual(core.restoreHistory(s, [first, last]), [first, last]);
  assert.deepEqual(core.restoreHistory(s, [null, last]), [last]);
  for (const bad of [null, { idx: board.fixed[0] }, { cat: -1 }, { prevCat: 999 }, { moves: 8 }]) {
    const snap = bad && { ...last, ...bad };
    assert.deepEqual(core.restoreHistory(s, [first, snap]), []);
  }
  assert.deepEqual(s.blocked, before);
});

test('封闭口袋提示与逐格封锁后重算连通区域一致', () => {
  const rnd = core.mulberry32(8128);
  for (const n of [9, 11, 13]) {
    const cat = (n * n - 1) / 2;
    const neighbors = core.hexNeighborsTable(n)[cat];
    for (let sample = 0; sample < 40; sample++) {
      const blocked = Uint8Array.from({ length: n * n }, (_, i) =>
        core.isEdgeCell(Math.floor(i / n), i % n, n) || rnd() < sample / 50);
      blocked[cat] = 0;
      const original = blocked.slice();
      let best = -1, score = -Infinity;
      for (let i = 0; i < blocked.length; i++) {
        if (blocked[i] || i === cat || !core.openDegree(n, blocked, cat)) continue;
        blocked[i] = 1;
        const value = -core.catPocketSize(n, blocked, cat) * 1000 + (neighbors.includes(i) ? 200 : 0);
        blocked[i] = 0;
        if (value > score) { best = i; score = value; }
      }
      assert.equal(core.computeHint({ n, cat, blocked }), best);
      assert.deepEqual(blocked, original);
    }
  }
});

test('普通落子只在封锁前后各寻路一次，落点距离与重算一致', () => {
  const ui = { searches: 0 };
  vm.runInNewContext(script.replace('function bfsFromEdges(n, blocked) {', '$& searches++;'), ui);
  const s = core.createStateFromBoard(core.generateBoard('medium', 17));
  const result = ui.core.applyPlayerMove(s, core.computeHint(s), () => 0);
  assert.equal(ui.searches, 2);
  assert.equal(result.catDist, core.bfsFromEdges(s.n, s.blocked).dist[s.cat]);
});

test('无尽通关只保存一次计分后的状态，刷新只构建下一关', () => {
  const saves = [];
  const ui = {
    builds: 0, performance, document: {}, clearTimeout() {}, setTimeout() {},
    localStorage: {
      setItem(k, raw) { if (k === 'yitrap-save') saves.push(JSON.parse(raw)); },
      getItem(k) { return k === 'yitrap-save' ? JSON.stringify(saves.at(-1)) : null; }
    }
  };
  vm.runInNewContext(script.replace('globalThis.core =', `
    sfxBlock = sfxWin = celebrate = burstParticles = syncBoardDOM = renderHUD = closeMenu = () => {};
    buildBoardDOM = () => { builds++; };
    const state = createStateFromBoard(generateBoard('endless', 13));
    G = { mode: 'endless', endlessLevel: 1, endlessScore: 0, endlessTraps: 0, state };
    const neighbors = hexNeighborsTable(state.n)[state.cat];
    for (const i of neighbors) state.blocked[i] = 1;
    const last = neighbors.find(i => !state.fixedMap[i]);
    state.blocked[last] = 0;
    handleHexClick(last);
    globalThis.restore = restoreOrStart;
    globalThis.core =`), ui);
  assert.equal(saves.length, 1);
  assert.equal(saves[0].endlessScore, core.endlessReward(1, 9, 1));
  assert.equal(saves[0].won, true);
  ui.restore();
  assert.equal(ui.builds, 1);
  assert.equal(saves[1].endlessLevel, 2);
  assert.equal(saves[1].endlessScore, saves[0].endlessScore);
  assert.equal(saves[1].endlessTraps, 1);
});
