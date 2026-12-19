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
  'globalThis.core = { MODES, DIFF_ORDER, ALL_MODES, INF, isEdgeCell, hexNeighborsTable, endlessSpec, getModeSpec, bfsFromEdges, catPocketSize, openDegree, generateBoard, createStateFromBoard, chooseCatMove, computeHint, applyPlayerMove, undoPlayerMove, endlessReward, mulberry32 };\n})();'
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
