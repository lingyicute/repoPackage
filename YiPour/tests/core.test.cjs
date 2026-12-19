// 核心规则回归：从 index.html 里按标记提取 CORE 段，验证出题可解、倒水规则、封盖判定。
// 运行：node tests/core.test.cjs
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const m = html.match(/\/\* CORE-START \*\/([\s\S]*?)\/\* CORE-END \*\//);
assert(m, '找不到 CORE 段');
const core = new Function(m[1] + '\nreturn { CAP, pourAmount, applyPour, isSolved, isSealed, solve, makePuzzle };')();
const { CAP, pourAmount, applyPour, isSolved, isSealed, solve, makePuzzle } = core;

// 规则
assert.strictEqual(pourAmount([[1, 2, 2], []], 0, 1), 2, '顶部整段同色一次倒完');
assert.strictEqual(pourAmount([[1, 2, 2], [3]], 0, 1), 0, '颜色不同不能倒');
assert.strictEqual(pourAmount([[1, 2, 2], [2, 2, 2]], 0, 1), 1, '空位不够只倒一部分');
assert.strictEqual(pourAmount([[1, 1, 1, 1], []], 0, 1), 0, '已封盖的管不能再动');
assert.strictEqual(pourAmount([[], [1]], 0, 1), 0, '空管不能作为源');
assert.strictEqual(pourAmount([[1], [1]], 0, 0), 0, '不能倒给自己');
assert(isSealed([2, 2, 2, 2]) && !isSealed([2, 2, 2]) && !isSealed([2, 2, 2, 3]));
assert(isSolved([[1, 1, 1, 1], [], [2, 2, 2, 2]]) && !isSolved([[1, 1, 1], [1]]));

// 出题：四种难度各 40 题，必须有解，且求解序列真的能把局面走通
for (const colors of [4, 7, 10, 12]) {
  // 额外一局让洗牌始终保持原序，强制走完所有重试。
  for (let i = 0; i <= 40; i++) {
    const { tubes, solution } = makePuzzle(colors, 2, i === 40 ? () => 0.99999 : Math.random);
    assert.strictEqual(tubes.length, colors + 2);
    const cnt = {};
    tubes.flat().forEach(c => { cnt[c] = (cnt[c] || 0) + 1; });
    assert(Object.keys(cnt).length === colors && Object.values(cnt).every(n => n === CAP), '每种颜色恰好 4 份');
    assert(!tubes.some(isSealed), '开局不应有已封盖的管');
    assert(solution, `${colors} 色出题失败`);
    const s = tubes.map(t => t.slice());
    for (const [a, b] of solution) assert(applyPour(s, a, b) > 0, '求解步骤必须合法');
    assert(isSolved(s), '求解序列必须能完成');
  }
}

// 提示不能改动当前局面；加管后空管不一定相邻。
const board = Object.freeze([[0, 1, 1, 1], [], [1, 0, 0, 0], [], []].map(Object.freeze));
const pathToWin = solve(board);
assert(pathToWin && pathToWin.length);
const replay = board.map(t => t.slice());
for (const [a, b] of pathToWin) assert(applyPour(replay, a, b) > 0);
assert(isSolved(replay));
assert.deepStrictEqual(solve(replay), []);

// 死局应返回 null
assert.strictEqual(solve([[0, 1, 0, 1], [1, 0, 1, 0]], 5000), null);

console.log('core tests passed');
