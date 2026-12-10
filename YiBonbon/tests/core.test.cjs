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
      assert.ok(res.top >= cfg.need - (cfg.need > 2 ? 0 : 0), '难度达标');
      const got = new Array(p.n);
      res.state.pl.forEach(c => { got[(c / p.n) | 0] = c % p.n; });
      assert.deepEqual(got, p.solution, '推理结果与唯一解一致');
    }
  });
}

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
      given.push(h.cell);
    }
  }
});
