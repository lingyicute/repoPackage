'use strict';
// 只载入 index.html 里 CORE-START / CORE-END 之间的纯逻辑，不需要浏览器。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf('/* ===== CORE-START');
const end = html.indexOf('/* ===== CORE-END');
assert.ok(start > 0 && end > start, 'CORE 区块缺失');
const core = new Function(`${html.slice(start, end)}
  return { CONFIGS, generatePuzzle, buildPuzzle, canFinish, findHint, countOdd, scoreLevel, timeLimit, mulberry32, BOARD };`)();
const { CONFIGS, generatePuzzle, buildPuzzle, canFinish, findHint, countOdd, scoreLevel, timeLimit, mulberry32, BOARD } = core;

function solveByHints(puzzle, rng) {
  const used = new Uint8Array(puzzle.edges.length);
  const first = findHint(puzzle, used, -1, rng);
  if (!first) return -1;
  let cur = first.start, steps = 0;
  while (steps < puzzle.edges.length) {
    const move = findHint(puzzle, used, cur, rng);
    if (!move) break;
    used[move.e] = 1; cur = move.to; steps++;
  }
  return steps;
}

test('四种难度都存在且参数递增', () => {
  assert.deepEqual(Object.keys(CONFIGS), ['easy', 'medium', 'hard', 'expert']);
  const list = Object.values(CONFIGS);
  for (let i = 1; i < list.length; i++) {
    assert.ok(list[i].cols > list[i - 1].cols);
    assert.ok(list[i].minEdges > list[i - 1].minEdges);
    assert.ok(list[i].mult > list[i - 1].mult);
  }
});

for (const [key, config] of Object.entries(CONFIGS)) {
  test(`${key}：随机 60 题全部有解，且边数、坐标合法`, () => {
    for (let seed = 1; seed <= 60; seed++) {
      const rng = mulberry32(seed * 977);
      const puzzle = generatePuzzle(config, rng);
      const n = puzzle.edges.length;
      assert.ok(n >= config.minEdges && n <= config.maxEdges, `边数 ${n}`);
      assert.equal(solveByHints(puzzle, rng), n, `seed ${seed} 无法一笔画完`);
      for (const v of puzzle.verts) assert.ok(v.x >= 0 && v.x <= BOARD && v.y >= 0 && v.y <= BOARD);
      const odd = countOdd(puzzle);
      assert.ok(odd === 0 || odd === 2, `奇点数 ${odd}`);
      // 没有重复线段 / 自环
      const seen = new Set(puzzle.edges.map(([a, b]) => { assert.notEqual(a, b); return a < b ? `${a}-${b}` : `${b}-${a}`; }));
      assert.equal(seen.size, n);
    }
  });
}

test('canFinish：能识别奇点过多、断开与走进死胡同', () => {
  // 一个“T”形：0-1, 1-2, 1-3（三个奇点 → 无解）
  const cfg = { cols: 3, rows: 2 };
  const t = buildPuzzle(cfg, [[0, 1], [1, 2], [1, 4]]);
  assert.equal(countOdd(t), 4);
  assert.equal(canFinish(t, new Uint8Array(3), 0), false);
  // 一条路：任一端点可以完成，中点不行
  const line = buildPuzzle(cfg, [[0, 1], [1, 2]]);
  const ends = line.verts.map((_, v) => canFinish(line, new Uint8Array(2), v));
  assert.deepEqual(ends.filter(Boolean).length, 2);
  // 两个不相连的环 → 不连通，无解
  const split = buildPuzzle({ cols: 5, rows: 2 }, [[0, 1], [1, 6], [6, 5], [5, 0], [3, 4], [4, 9], [9, 8], [8, 3]]);
  assert.equal(canFinish(split, new Uint8Array(8), 0), false);
});

test('走进死胡同后 findHint 返回 null', () => {
  const rng = mulberry32(7);
  const puzzle = generatePuzzle(CONFIGS.medium, rng);
  const used = new Uint8Array(puzzle.edges.length);
  // 找一条会让题目失去解的走法
  let found = false;
  for (let v = 0; v < puzzle.verts.length && !found; v++) {
    for (const { e, to } of puzzle.adj[v]) {
      used[e] = 1;
      if (!canFinish(puzzle, used, to)) { found = true; assert.equal(findHint(puzzle, used, to, rng), null); }
      used[e] = 0;
      if (found) break;
    }
  }
  assert.ok(found, '应当能找到至少一种走进死胡同的走法');
});

test('计分：一气呵成、连击与倍率', () => {
  const cfg = CONFIGS.hard;
  const puzzle = { edges: new Array(20).fill([0, 1]) };
  const slow = scoreLevel(cfg, puzzle, 999, false, 0);
  assert.equal(slow.points, 100 * cfg.mult);
  assert.equal(slow.seconds, cfg.gain);
  const clean = scoreLevel(cfg, puzzle, 0, true, 3);
  assert.equal(clean.points, (100 + 60 + 60 + 15 * 2) * cfg.mult);
  assert.equal(clean.seconds, cfg.gain + 4);
  assert.ok(timeLimit(cfg) > cfg.time);
});

test('起点提示覆盖所有合法起点，排除孤点、断开的残图和已经画完的题目', () => {
  const puzzle = buildPuzzle({ cols: 4 }, [[0, 1], [1, 4], [4, 0], [1, 2], [2, 3], [3, 6], [6, 2]], mulberry32(7));
  for (let mask = 0; mask < 1 << puzzle.edges.length; mask++) {
    const used = Uint8Array.from(puzzle.edges, (_, e) => (mask >> e) & 1);
    const starts = puzzle.adj.flatMap((edges, v) =>
      edges.some(({ e }) => !used[e]) && canFinish(puzzle, used, v) ? [v] : []);
    if (!starts.length) assert.equal(findHint(puzzle, used, -1), null);
    starts.forEach((start, i) => {
      assert.deepEqual(findHint(puzzle, used, -1, () => (i + .5) / starts.length), { start });
    });
  }
});

test('反复重抽对角线后保留的题目仍然有解且没有交叉', () => {
  // 让环数要求无法满足，走满 400 次尝试后使用最佳候选。
  const rng = mulberry32(13);
  const puzzle = generatePuzzle({ ...CONFIGS.expert, minCycles: 100 }, rng);
  assert.equal(solveByHints(puzzle, rng), puzzle.edges.length);
  const cells = new Set();
  for (const [a, b] of puzzle.edges) {
    const u = puzzle.verts[a], v = puzzle.verts[b];
    if (u.x === v.x || u.y === v.y) continue;
    const cell = `${Math.min(u.x, v.x)},${Math.min(u.y, v.y)}`;
    assert.ok(!cells.has(cell));
    cells.add(cell);
  }
  assert.ok(cells.size > 0);
});
