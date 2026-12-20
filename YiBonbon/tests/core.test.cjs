'use strict';
// 运行：node --test tests/   （无需任何依赖）
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCore } = require('./helpers.cjs');

const Core = loadCore();
const PER_LEVEL = Number(process.env.PUZZLES || 6);

function connected(n, reg, k) {
  const cells = [];
  reg.forEach((v, i) => { if (v === k) cells.push(i); });
  if (!cells.length) return false;
  const seen = new Set([cells[0]]), stack = [cells[0]];
  while (stack.length) {
    const c = stack.pop(), r = (c / n) | 0, x = c % n;
    for (const d of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const rr = r + d[0], xx = x + d[1];
      if (rr < 0 || rr >= n || xx < 0 || xx >= n) continue;
      const j = rr * n + xx;
      if (reg[j] === k && !seen.has(j)) { seen.add(j); stack.push(j); }
    }
  }
  return seen.size === cells.length;
}

function checkSolution(p) {
  const { n, reg, solution } = p;
  assert.equal(solution.length, n);
  assert.equal(new Set(solution).size, n, '每列一颗');
  assert.equal(new Set(solution.map((c, r) => reg[r * n + c])).size, n, '每个颜色一颗');
  for (let r = 0; r + 1 < n; r++) assert.ok(Math.abs(solution[r] - solution[r + 1]) >= 2, '糖果不相邻（含斜角）');
}

for (const level of Object.keys(Core.LEVELS)) {
  test(`${level}: 每一局都合法、唯一解、可逻辑推理`, () => {
    for (let seed = 1; seed <= PER_LEVEL; seed++) {
      const p = Core.generate(level, Core.mulberry32(seed * 7919));
      const cfg = Core.LEVELS[level];
      assert.equal(p.n, cfg.size);
      assert.equal(p.reg.length, p.n * p.n);
      for (let k = 0; k < p.n; k++) assert.ok(connected(p.n, p.reg, k), `区域 ${k} 连通且非空`);
      assert.equal(new Set(p.reg).size, p.n, '区域数 = 边长');
      checkSolution(p);
      // 独立的穷举计数：必须恰好一个解
      assert.equal(Core.countSolutions(p.n, p.reg, 3), 1, '穷举验证：解唯一');
      // 求解器：只用不超过 cap 级的逻辑规则就能完整解出，且结果与穷举解一致
      const res = Core.analyze(p.n, p.reg, cfg.cap, null, false);
      assert.ok(res.solved, '逻辑可解');
      assert.ok(res.top >= cfg.need, '难度达标');
      assert.deepEqual(p.rating, { top: res.top, uses: res.uses });
      assert.ok(p.rating.uses[cfg.need] >= cfg.minUses);
      assert.deepEqual(p.solution, Core.findSolution(p.n, p.reg), '独立穷举与存储解一致');
      const got = new Array(p.n);
      res.state.pl.forEach(c => { got[(c / p.n) | 0] = c % p.n; });
      assert.deepEqual(got, p.solution, '推理结果与唯一解一致');
    }
  });
}

test('联合推理：两条线只含两个区域时，枚举其余四个区域排除线外候选', () => {
  const rows = ['000111', '000111', '022331', '042331', '042551', '444555'].join('');
  const transpose = i => i % 6 * 6 + Math.floor(i / 6);
  for (const index of [i => i, transpose]) {
    const reg = Array.from({ length: 36 }, (_, i) => Number(rows[index(i)]));
    const { log, uses } = Core.analyze(6, reg, 3, null, true);
    const expected = [12, 17, 18, 23, 24, 29].map(index).sort((a, b) => a - b);
    assert.equal(uses[3], 1);
    assert.deepEqual(log.map(e => e.elim), expected);
  }
});

test('逐级难度：困难需要联合推理，专家需要反证', () => {
  const hard = Core.generate('hard', Core.mulberry32(11));
  assert.ok(!Core.analyze(hard.n, hard.reg, 2, null, false).solved, '困难题不能只靠 1~2 级规则解开');
  assert.ok(Core.analyze(hard.n, hard.reg, 3, null, false).solved);
  const expert = Core.generate('expert', Core.mulberry32(12));
  assert.ok(!Core.analyze(expert.n, expert.reg, 3, null, false).solved, '专家题不能只靠 1~3 级规则解开');
  assert.ok(Core.analyze(expert.n, expert.reg, 4, null, false).solved);
});

test('提示：始终指向唯一解中的格子，且依次采纳后可以走完整局', () => {
  for (const level of ['easy', 'medium', 'hard', 'expert']) {
    const p = Core.generate(level, Core.mulberry32(99));
    const sol = new Set(p.solution.map((c, r) => r * p.n + c));
    const given = [];
    while (given.length < p.n) {
      const h = Core.hint(p.n, p.reg, given);
      assert.ok(h, '总有下一步');
      assert.ok(sol.has(h.cell), '提示格必然有糖');
      assert.ok(!given.includes(h.cell));
      const { log } = Core.analyze(p.n, p.reg, 4, given, true);
      const first = log.findIndex(e => e.place !== undefined);
      assert.equal(h.cell, log[first].place);
      assert.equal(h.rule, log[first].rule);
      assert.equal(h.level, Math.max(...log.slice(0, first + 1).map(e => e.level)));
      given.push(h.cell);
    }
    assert.equal(Core.hint(p.n, p.reg, given), null);
  }
});

test('已知糖果重复、冲突或越界时不能判定为解，也不给提示', () => {
  const { n, reg } = Core.generate('easy', Core.mulberry32(42));
  for (const given of [Array(n).fill(0), [0, 3], [0, 2 * n], [0, n + 1], [-1], [n * n], [0.5]]) {
    const res = Core.analyze(n, reg, 4, given, false);
    assert.equal(res.solved, false);
    assert.equal(res.state.contra, true);
    assert.equal(Core.hint(n, reg, given), null);
  }
});

test('空盘搜索：普通、单格和空区域的解数与独立穷举一致', () => {
  const rnd = Core.mulberry32(17);
  const n = 6, cols = Core.placeCandies(n, rnd);
  const rows = Array.from({ length: n * n }, (_, i) => Math.floor(i / n));
  const single = rows.map((k, i) => k === 0 && i !== cols[0] ? 1 : k);
  const empty = rows.map(k => k === 0 ? 1 : k);
  for (const reg of [rows, single, empty]) {
    const expected = Core.countSolutions(n, reg, 1000);
    assert.equal(Core.countWithAlt(n, reg, cols, 1000).count, expected);
  }
});

test('计入预设解后不重复计数，首个不同解与完整搜索一致', () => {
  const rnd = Core.mulberry32(101);
  for (const n of [6, 8, 10, 12]) {
    for (let i = 0; i < 20; i++) {
      const cols = Core.placeCandies(n, rnd);
      const reg = Core.growRegions(n, cols, rnd);
      const full = Core.countWithAlt(n, reg, cols, 2);
      assert.deepEqual(Core.countWithAlt(n, reg, cols, 2, true), full);
    }
  }
  const { n, reg, solution } = Core.generate('easy', rnd);
  assert.deepEqual(Core.countWithAlt(n, reg, solution, 2, true), { count: 1, alt: null });
});

test('出题可在一次尝试中暂停，交错续跑不改变题目和尝试次数', () => {
  const make = () => Core.makeGenerator('expert', Core.mulberry32(99));
  const sliced = make();
  assert.equal(sliced.step(0), null);
  assert.equal(sliced.step(0), null);
  assert.equal(sliced.attempts, 1);
  const whole = make();
  const expected = whole.step(Infinity);
  const other = Core.makeGenerator('expert', Core.mulberry32(100));
  let result = null, second = null;
  for (let i = 0; !result && i < whole.attempts * 422; i++) {
    second ??= other.step(0);
    result = sliced.step(0);
  }
  assert.deepEqual(second ?? other.step(Infinity), Core.generate('expert', Core.mulberry32(100)));
  assert.deepEqual(result, expected);
  assert.equal(sliced.attempts, whole.attempts);
});
