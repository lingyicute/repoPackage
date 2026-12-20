const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

// 直接加载发布的单文件代码（不额外暴露调试 API）：去掉 init() 调用，在 IIFE 结尾导出核心函数。
const scripts = [...fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)];
let script = scripts[scripts.length - 1][1];
script = script.replace(/\binit\(\);\s*\}\)\(\);\s*$/, 'globalThis.core = { MODES, ORDER, genLevel, initState, tryMove, undoMove, isSolved, isDeadlocked, Solver, Heap, firstPush, verifyLevel, nbTable, countDone, lowerBound, validRecords, savedMode, savedTheme };\n})();');
assert.ok(script.includes('globalThis.core'), '没有找到 init() 结尾，测试无法导出核心函数');
const context = vm.createContext({ performance, document: { querySelector: () => null }, localStorage: { getItem: () => null }, navigator: {} });
vm.runInContext(script, context);
const core = context.core;

function solve(L, s, cap = 300000) {
  const sv = core.Solver(L, s, cap);
  while (sv.run(1000) === 'run');
  return sv;
}

test('每个难度的箱子数量符合设定，且互不相同', () => {
  assert.deepEqual(Array.from(core.ORDER, k => core.MODES[k].k), [2, 3, 5, 7]);
});

test('难度递增：棋盘越来越大，困难/专家比简单/中等明显更大更难', () => {
  assert.deepEqual(Array.from(core.ORDER, k => core.MODES[k].n), [7, 7, 7, 8]);
  const avgLB = mode => {
    let sum = 0;
    for (let seed = 1; seed <= 20; seed++) sum += core.genLevel(mode, seed * 6007).lb;
    return sum / 20;
  };
  const lb = Object.fromEntries(core.ORDER.map(k => [k, avgLB(k)]));
  for (let i = 1; i < core.ORDER.length; i++) assert.ok(lb[core.ORDER[i]] > lb[core.ORDER[i - 1]], `难度没有递增：${JSON.stringify(lb)}`);
  assert.ok(lb.hard >= 3.5 * 5 && lb.expert >= 3.5 * 7, `困难/专家的推动下界太低：${JSON.stringify(lb)}`);
});

test('生成的每一关都有解：按记录的解真的能推完（4 种难度 × 60 个种子）', () => {
  for (const mode of core.ORDER) {
    for (let seed = 1; seed <= 60; seed++) {
      const L = core.genLevel(mode, seed * 7919);
      assert.ok(L, `${mode}#${seed} 生成失败`);
      assert.equal(L.boxes.length, core.MODES[mode].k);
      assert.equal(new Set(L.boxes).size, L.boxes.length, '箱子重叠');
      assert.equal(new Set(L.goals).size, L.goals.length, '目标重叠');
      for (const b of L.boxes) assert.ok(!L.walls[b], '箱子在墙里');
      assert.ok(!L.walls[L.player] && !L.boxes.includes(L.player), '玩家位置非法');
      assert.ok(core.verifyLevel(L), `${mode}#${seed} 的记录解无法通关`);
      assert.ok(L.sol.length >= 4, '关卡太简单');
    }
  }
});

test('同一个种子生成同一张地图', () => {
  const a = core.genLevel('hard', 12345), b = core.genLevel('hard', 12345);
  assert.deepEqual(Array.from(a.walls), Array.from(b.walls));
  assert.deepEqual(a.boxes, b.boxes);
  assert.equal(a.player, b.player);
  assert.deepEqual(Array.from(a.boxes), [26, 37, 35, 41, 25]);
  assert.equal(a.player, 48);
  assert.equal(a.sol.length, 286);
  assert.deepEqual(a.sol, b.sol);
});

test('沿着解走的每一个中间局面都不会被误判为死局', () => {
  for (const mode of core.ORDER) {
    for (let seed = 1; seed <= 25; seed++) {
      const L = core.genLevel(mode, seed * 104729);
      const s = core.initState(L);
      assert.ok(!core.isDeadlocked(L, s), `${mode}#${seed} 开局被误判死局`);
      for (const d of L.sol) {
        core.tryMove(L, s, d);
        assert.ok(!core.isDeadlocked(L, s), `${mode}#${seed} 解的中途被误判死局`);
      }
      assert.ok(core.isSolved(L, s));
    }
  }
});

test('撤销能精确还原状态', () => {
  const L = core.genLevel('medium', 2024), s = core.initState(L);
  const snap = JSON.stringify([s.p, s.pos, Array.from(s.occ)]);
  const hist = [];
  for (const d of L.sol.slice(0, 40)) { const r = core.tryMove(L, s, d); if (r) hist.push(r); }
  while (hist.length) core.undoMove(s, hist.pop());
  assert.equal(JSON.stringify([s.p, s.pos, Array.from(s.occ)]), snap);
});

test('求解器：简单/中等关卡能解出并通关', () => {
  for (const mode of ['easy', 'medium']) {
    for (let seed = 1; seed <= 12; seed++) {
      const L = core.genLevel(mode, seed * 31337), s = core.initState(L);
      const sv = solve(L, s);
      assert.equal(sv.status, 'done', `${mode}#${seed} 求解失败`);
      // 把求解器的“推”逐个执行：先走到推的位置，再推
      const st = core.initState(L);
      const nb = core.nbTable(L.n);
      for (const mv of sv.path) {
        const stand = nb[(mv.d + 2) & 3][mv.from];
        const prev = new Int16Array(L.n * L.n).fill(-2), dir = new Int8Array(L.n * L.n), q = [st.p];
        prev[st.p] = -1;
        for (let h = 0; h < q.length; h++) for (let d = 0; d < 4; d++) {
          const u = nb[d][q[h]];
          if (u >= 0 && !L.walls[u] && st.occ[u] < 0 && prev[u] === -2) { prev[u] = q[h]; dir[u] = d; q.push(u); }
        }
        assert.notEqual(prev[stand], -2, '求解器给出了到达不了的推动');
        const walk = []; for (let v = stand; prev[v] >= 0; v = prev[v]) walk.push(dir[v]);
        for (const d of walk.reverse()) assert.ok(core.tryMove(L, st, d));
        assert.ok(core.tryMove(L, st, mv.d).push);
      }
      assert.ok(core.isSolved(L, st));
    }
  }
});

test('开局提示来自记录的解，且确实是一次推动', () => {
  const L = core.genLevel('hard', 777), mv = core.firstPush(L);
  assert.ok(mv && L.boxes.includes(mv.from));
});

test('死局检测：角落里的箱子', () => {
  const L = core.genLevel('easy', 99), s = core.initState(L);
  const n = L.n;
  // 找一个不是目标点的死格，把一个箱子挪进去
  let dead = -1;
  for (let i = 0; i < n * n; i++) if (!L.walls[i] && L.dist[i] >= 999 && !L.isGoal[i] && s.occ[i] < 0) { dead = i; break; }
  if (dead >= 0) {
    s.occ[s.pos[0]] = -1; s.pos[0] = dead; s.occ[dead] = 0;
    assert.ok(core.isDeadlocked(L, s));
  }
});

test('死局检测：2×2 的箱子互相卡死；放在目标点上则不算', () => {
  const L = core.genLevel('easy', 99), n = L.n;
  const s = core.initState(L);
  // 在棋盘中找一个完全空旷的 2×2，把箱子摆进去（只要有两个箱子不在目标点上，就一定卡死）
  let spot = -1;
  for (let y = 0; y < n - 1 && spot < 0; y++) for (let x = 0; x < n - 1; x++) {
    const c = [y * n + x, y * n + x + 1, (y + 1) * n + x, (y + 1) * n + x + 1];
    if (c.every(i => !L.walls[i])) { spot = y * n + x; break; }
  }
  assert.ok(spot >= 0);
  const L4 = { ...L, k: 4, goals: [], isGoal: new Uint8Array(n * n), boxes: [spot, spot + 1, spot + n, spot + n + 1] };
  L4.dist = new Int16Array(n * n).fill(0);            // 没有死格，纯靠“冻结”判断
  const s4 = core.initState(L4);
  assert.ok(core.isDeadlocked(L4, s4), '2×2 箱子块应该判为死局');
  for (const b of L4.boxes) L4.isGoal[b] = 1;
  assert.ok(!core.isDeadlocked(L4, s4), '全在目标点上不是死局');
});

test('求解器：困难/专家关卡也能解出，并且推动次数不小于下界', () => {
  for (const mode of ['hard', 'expert']) {
    for (let seed = 1; seed <= 4; seed++) {
      const L = core.genLevel(mode, seed * 4243), s = core.initState(L);
      const sv = solve(L, s, 400000);
      assert.equal(sv.status, 'done', `${mode}#${seed} 求解失败`);
      assert.ok(sv.path.length >= core.lowerBound(L, L.boxes), '求解器的解比下界还短，说明下界或求解器有错');
      // 求解器走过的每个局面都不应被判为死局（即死局剪枝没有误杀）
      const st = core.initState(L), nb = core.nbTable(L.n);
      for (const mv of sv.path) {
        const stand = nb[(mv.d + 2) & 3][mv.from];
        const prev = new Int16Array(L.n * L.n).fill(-2), dir = new Int8Array(L.n * L.n), q = [st.p];
        prev[st.p] = -1;
        for (let h = 0; h < q.length; h++) for (let d = 0; d < 4; d++) {
          const u = nb[d][q[h]];
          if (u >= 0 && !L.walls[u] && st.occ[u] < 0 && prev[u] === -2) { prev[u] = q[h]; dir[u] = d; q.push(u); }
        }
        assert.notEqual(prev[stand], -2);
        const walk = []; for (let v = stand; prev[v] >= 0; v = prev[v]) walk.push(dir[v]);
        for (const d of walk.reverse()) core.tryMove(L, st, d);
        assert.ok(core.tryMove(L, st, mv.d).push);
        assert.ok(!core.isDeadlocked(L, st) || core.isSolved(L, st), `${mode}#${seed} 解的途中被误判死局`);
      }
      assert.ok(core.isSolved(L, st));
    }
  }
});

test('死局检测：两个箱子沿边只能到达同一个目标，撤销后解除', () => {
  const L = core.genLevel('easy', 3), s = core.initState(L);
  for (const d of [3, 3, 2, 3, 0, 0, 0, 0]) assert.ok(core.tryMove(L, s, d));
  assert.ok(!core.isDeadlocked(L, s));
  const push = core.tryMove(L, s, 0);
  assert.ok(push.push);
  assert.ok(s.pos.every(b => L.dist[b] === 1));
  assert.ok(core.isDeadlocked(L, s));
  core.undoMove(s, push);
  assert.ok(!core.isDeadlocked(L, s));
});

test('求解器：最后一次允许的展开找到解仍算成功', () => {
  const L = core.genLevel('easy', 3), s = core.initState(L);
  let last;
  for (const d of L.sol) {
    last = core.tryMove(L, s, d);
    if (core.isSolved(L, s)) break;
  }
  core.undoMove(s, last);
  const sv = solve(L, s, 1);
  assert.equal(sv.status, 'done');
  assert.equal(sv.nodes, 1);
  assert.equal(sv.path.length, 1);
  assert.equal(solve(L, core.initState(L), 1).status, 'fail');
});

// 在独立上下文里运行实际的提示流程，模拟搜索达到上限，不等待真实定时器。
function hintGame(search = () => 'fail') {
  const boxWrites = [], undoButton = {};
  let visible = false;
  const toast = { classList: { add() { visible = true; }, remove() { visible = false; } } };
  const el = { classList: { contains: () => false, remove() {}, add() {}, toggle() {} },
    style: { setProperty() {} }, querySelector: () => null, appendChild() {} };
  const ctx = vm.createContext({ performance, navigator: {}, boxWrites, search, clearTimeout() {}, clearInterval() {},
    setTimeout(fn, ms) { if (!ms) ctx.tick = fn; return 1; },
    document: { querySelector: s => s === '#toast' ? toast : s === '#btnUndo' ? undoButton : el, querySelectorAll: () => [], createElement: () => el } });
  vm.runInContext(script.replace('globalThis.core =', `
    const L = genLevel('easy', 3);
    G = { L, mode: L.mode, s: initState(L), hist: [], pushes: 0, hints: HINTS, moves: 0, dead: false, over: false };
    scrim = playerEl = document.querySelector();
    boxEls = L.boxes.map((_, i) => ({ ...playerEl, style: { setProperty(k) { if (k === '--x') boxWrites.push(i); } } }));
    Solver = () => ({ run: search });
    globalThis.game = { G, move, undo, useHint, firstPush, clearHint };
    globalThis.core =`), ctx);
  return { ...ctx.game, ctx, boxWrites, undoButton, toastVisible: () => visible };
}

test('提示搜索达到上限：只走路或撤销首次推动后仍可使用开局解', () => {
  const { G, move, undo, useHint, firstPush } = hintGame();
  const { d } = firstPush(G.L);
  assert.ok(move(0));
  assert.equal(G.pushes, 0);
  useHint();
  assert.equal(G.hints, 2);
  assert.ok(move(2));
  assert.ok(move(d));
  assert.equal(G.pushes, 1);
  useHint();
  assert.equal(G.hints, 2);
  undo();
  useHint();
  assert.equal(G.hints, 1);
});

test('提示箭头仍在显示时重复请求不再扣次数', () => {
  const { G, useHint, clearHint } = hintGame();
  useHint();
  useHint();
  assert.equal(G.hints, 2);
  clearHint();
  useHint();
  assert.equal(G.hints, 1);
});

test('读取记录时保留有效难度的正整数，忽略损坏的计数', () => {
  for (const data of [null, 'bad', [], { easy: -1, medium: 1.5, hard: '3', expert: {} }]) {
    assert.deepEqual({ ...core.validRecords(data) }, {});
  }
  assert.deepEqual({ ...core.validRecords({ easy: 21, hard: 0, expert: 3, other: 1 }) }, { easy: 21, expert: 3 });
});

test('只恢复已知难度的字符串', t => {
  const store = context.localStorage;
  t.after(() => { context.localStorage = store; });
  for (const mode of ['constructor', 'unknown', ['hard'], null, ...core.ORDER]) {
    context.localStorage = { getItem: () => JSON.stringify(mode) };
    assert.equal(core.savedMode(), core.ORDER.includes(mode) ? mode : 'easy');
  }
});

test('死局警告在步行和撤销步行后保持，撤销推动后解除', () => {
  const { G, move, undo } = hintGame();
  for (const d of [3, 3, 2, 3, 0, 0, 0, 0, 0]) assert.ok(move(d));
  assert.equal(G.dead, true);
  assert.ok(move(2));
  assert.equal(G.dead, true);
  undo();
  assert.equal(G.dead, true);
  undo();
  assert.equal(G.dead, false);
});

test('死局检测：玩家够不到推箱站位，剩下的推动只能进死格', () => {
  const L = core.genLevel('easy', 3), s = core.initState(L);
  for (const d of [3, 2, 3, 0, 0, 0, 0, 3, 0, 3, 3, 3, 0, 1]) assert.ok(core.tryMove(L, s, d));
  assert.ok(!core.isDeadlocked(L, s));
  const push = core.tryMove(L, s, 1);
  assert.ok(push.push);
  assert.ok(core.lowerBound(L, s.pos) < 999);
  assert.equal(solve(L, s).status, 'fail');
  assert.ok(core.isDeadlocked(L, s));
  core.undoMove(s, push);
  assert.ok(!core.isDeadlocked(L, s));
});

test('主题设置损坏时按字段恢复默认值，数组不会被当作主题保存', t => {
  const store = context.localStorage;
  t.after(() => { context.localStorage = store; });
  for (const data of [null, [], { dark: 'false', hue: { toString: 0 } }]) {
    context.localStorage = { getItem: () => JSON.stringify(data) };
    assert.equal(JSON.stringify(core.savedTheme(false)), JSON.stringify({ dark: false, hue: 270 }));
  }
  context.localStorage = { getItem: () => '{"dark":false,"hue":-1.2}' };
  assert.deepEqual({ ...core.savedTheme(true) }, { dark: false, hue: 359 });
});

test('走到推箱位置和撤销步行都保留提示，箱子移动后才清除', () => {
  const { G, move, undo, useHint, firstPush } = hintGame();
  useHint();
  assert.ok(move(0));
  useHint();
  assert.equal(G.hints, 2);
  undo();
  useHint();
  assert.equal(G.hints, 2);
  assert.ok(move(firstPush(G.L).d));
  assert.equal(G.pushes, 1);
  undo();
  useHint();
  assert.equal(G.hints, 1);
});

test('计时器按整秒刷新，隐藏时暂停，通关时结清不足一秒的时间', () => {
  let now = 100, delay;
  const el = {};
  const ctx = vm.createContext({ performance: { now: () => now }, document: { querySelector: () => el },
    setTimeout(fn, ms) { delay = ms; return 1; }, clearTimeout() { delay = null; } });
  vm.runInContext(script.replace('globalThis.core =', `
    G = { elapsed: 0, started: true, lastTick: null };
    globalThis.clock = { G, updateClock };
    globalThis.core =`), ctx);
  const { G, updateClock } = ctx.clock;
  updateClock();
  assert.equal(delay, 1000);
  now += 1250;
  ctx.document.hidden = true;
  updateClock();
  assert.equal(delay, null);
  assert.equal(el.textContent, '00:01');
  now += 9000;
  ctx.document.hidden = false;
  updateClock();
  assert.equal(delay, 750);
  now += 800;
  updateClock(true);
  assert.equal(G.elapsed, 2050);
  assert.equal(el.textContent, '00:02');
  assert.equal(delay, null);
});

function inputGame() {
  const events = {}, board = {}, moves = [];
  const pad = { addEventListener(type, fn) { events[type] = fn; } };
  const el = { addEventListener() {}, setAttribute() {}, appendChild() {}, dataset: {} };
  const gridEl = { addEventListener(type, fn) { board[type] = fn; } };
  let pending = false;
  const ctx = vm.createContext({ window: el, moves, gridEl, clearInterval() {},
    setTimeout() { pending = true; return 1; }, clearTimeout(id) { if (id === 1) pending = false; },
    document: { ...el, querySelector: s => s === '#dpad' ? pad : el, createElement: () => el } });
  vm.runInContext(script.replace('globalThis.core =', `
    G = { hist: [] };
    globalThis.undo = undo;
    grid = gridEl;
    scrim = dlg = document.querySelector();
    move = d => moves.push(d);
    bindEvents();
    walkTimer = 1;
    globalThis.walking = () => !!walkTimer;
    globalThis.core =`), ctx);
  return { events, board, moves, walking: ctx.walking, undo: ctx.undo, pending: () => pending };
}

test('按下棋盘时立即停下自动行走，不等到手指抬起', () => {
  const { board, walking } = inputGame();
  assert.ok(walking());
  board.pointerdown({ isPrimary: true, button: 0, pointerId: 2, preventDefault() {} });
  assert.ok(!walking());
});

test('方向按钮支持键盘激活，忽略右键和重复点击事件', () => {
  const { events, moves } = inputGame();
  const target = { closest: () => ({ dataset: { d: '2' } }) };
  events.pointerdown({ target, isPrimary: true, button: 2 });
  events.pointerdown({ target, isPrimary: false, button: 0 });
  assert.deepEqual(moves, []);
  events.pointerdown({ target, isPrimary: true, button: 0, preventDefault() {} });
  events.click({ target, detail: 1 });
  assert.deepEqual(moves, [2]);
  events.click({ target, detail: 0 });
  assert.deepEqual(moves, [2, 2]);
});

test('棋盘只接受主键，其他触点取消不打断正在进行的滑动', () => {
  const { board, moves, walking } = inputGame();
  const pen = { pointerType: 'pen', pointerId: 1, isPrimary: true, clientX: 0, clientY: 0, preventDefault() {} };
  board.pointerdown({ ...pen, button: 2 });
  assert.ok(walking());
  board.pointerdown({ ...pen, button: 0 });
  board.pointercancel({ pointerId: 2 });
  board.pointerup({ ...pen, clientX: 30 });
  assert.deepEqual(moves, [1]);
  board.pointerdown({ ...pen, button: 0 });
  board.pointercancel(pen);
  board.pointerup({ ...pen, clientX: 30 });
  assert.deepEqual(moves, [1]);
});

test('提示箭头只在棋盘可见时计时，暂停时不能重复扣次数', () => {
  let now = 0, covered = false, id = 0;
  const timers = new Map();
  const el = { classList: { contains: () => covered, add() {}, remove() {} },
    style: { setProperty() {} }, appendChild() {}, querySelector: () => null };
  const ctx = vm.createContext({ performance: { now: () => now }, document: { createElement: () => el }, el,
    setTimeout(fn, ms) { timers.set(++id, ms); return id; }, clearTimeout(key) { timers.delete(key); } });
  vm.runInContext(script.replace('globalThis.core =', `
    G = { s: { occ: [0] }, hints: 2 };
    scrim = el; boxEls = [el];
    showHint({ from: 0, d: 1 });
    globalThis.hint = { useHint, clearHint, syncHintTimer };
    globalThis.core =`), ctx);
  const { useHint, clearHint, syncHintTimer } = ctx.hint;
  assert.deepEqual([...timers.values()], [4200]);
  now = 1200; covered = true; syncHintTimer();
  assert.equal(timers.size, 0);
  useHint();
  ctx.document.hidden = true; syncHintTimer();
  now = 9000; covered = false; syncHintTimer();
  assert.equal(timers.size, 0);
  ctx.document.hidden = false; syncHintTimer();
  assert.deepEqual([...timers.values()], [3000]);
  covered = true; syncHintTimer(); clearHint();
  covered = false; syncHintTimer();
  assert.equal(timers.size, 0);
});

test('求解队列按代价出队，同价时保持原来的选路顺序', () => {
  const heap = core.Heap();
  [4, 2, 2, 1, 5, 2].forEach((f, id) => heap.push({ f, id }));
  const order = [];
  while (heap.size) order.push(heap.pop().id);
  assert.deepEqual(order, [3, 5, 1, 2, 0, 4]);
});

test('推箱后收起旧提示，撤销死局后收起警告', () => {
  const { G, move, undo, firstPush, useHint, toastVisible } = hintGame();
  useHint();
  assert.ok(toastVisible());
  assert.ok(move(firstPush(G.L).d));
  assert.ok(!toastVisible());
  undo();
  for (const d of [3, 3, 2, 3, 0, 0, 0, 0, 0]) assert.ok(move(d));
  assert.ok(toastVisible());
  undo();
  assert.ok(!toastVisible());
});

test('步行和撤销只更新玩家与步数，推动只重绘对应的箱子', () => {
  const { G, move, undo, firstPush, boxWrites, undoButton } = hintGame();
  assert.ok(move(0));
  assert.equal(undoButton.disabled, false);
  undo();
  assert.equal(undoButton.disabled, true);
  assert.deepEqual(boxWrites, []);
  const { from, d } = firstPush(G.L), id = G.s.occ[from];
  assert.ok(move(d));
  undo();
  assert.deepEqual(boxWrites, [id, id]);
});

test('首步尚未走出时撤销也会取消自动行走', () => {
  const { undo, walking } = inputGame();
  assert.ok(walking());
  undo();
  assert.ok(!walking());
});

test('长按方向键不受其他指针离开影响，松手或操作棋盘时停止', () => {
  const { events, board, pending } = inputGame();
  const target = { closest: () => ({ dataset: { d: '1' } }) };
  const touch = { target, isPrimary: true, button: 0, pointerId: 2, preventDefault() {} };
  events.pointerdown(touch);
  events.pointerleave({ isPrimary: true, pointerId: 1 });
  assert.ok(pending());
  events.pointerup(touch);
  assert.ok(!pending());
  events.pointerdown(touch);
  board.pointerdown({ ...touch, pointerId: 1 });
  assert.ok(!pending());
});

test('切到后台中断提示搜索时收起思考消息，不扣提示次数', () => {
  const { G, useHint, ctx, toastVisible } = hintGame(() => 'run');
  useHint();
  assert.ok(G.solving && toastVisible());
  ctx.document.hidden = true;
  ctx.tick();
  assert.equal(G.solving, false);
  assert.equal(G.hints, 3);
  assert.ok(!toastVisible());
});

test('连续两次推动都处于死局时，撤销第二次推动仍保留警告', () => {
  const { G, move, undo } = hintGame();
  for (const d of [3, 3, 2, 3, 0, 0, 0, 0, 0, 1, 0, 3]) assert.ok(move(d));
  assert.ok(G.hist.at(-1).push && G.dead);
  undo();
  assert.equal(G.dead, true);
  undo(); undo(); undo();
  assert.equal(G.dead, false);
});
