// node tests/core.test.cjs —— 零依赖：直接截取 index.html 里的 CORE 段运行。
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const core = html.slice(html.indexOf('/* ========== CORE'), html.indexOf('/* ========== /CORE'));
const { CONFIGS, deal, addToTray } = new Function(`${core}; return { CONFIGS, deal, addToTray };`)();

for (const key of ['easy', 'medium', 'hard', 'expert']) {
  const config = CONFIGS[key];
  for (let round = 0; round < 100; round++) {
    const fruits = deal(config);
    assert.strictEqual(fruits.length, config.count);
    assert(fruits.every(f => f.s >= .8 && f.s <= 1.2 && f.r >= 0 && f.r < 360), `${key}: 朝向或大小越界`);
    assert(fruits.every(f => Number.isInteger(f.t) && f.t >= 0 && f.t < config.kinds), `${key}: 种类越界`);
    let tray = [];
    for (const fruit of fruits.slice().sort((a, b) => a.t - b.t)) {
      tray = addToTray(tray, fruit).tray;
      assert(tray.length < config.slots, `${key}: 暂存区溢出`);
    }
    assert.strictEqual(tray.length, 0, `${key}: 没有清空`);
  }
  console.log(`✓ ${config.label}：100 局发牌通过`);
}
