'use strict';
// 端到端测试（需要 Playwright）：npm i -D playwright && npx playwright install chromium && node tests/ui.spec.cjs
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { INDEX, loadCore } = require('./helpers.cjs');

const Core = loadCore();
const SEED = 42;
const MULBERRY = Core.mulberry32.toString();

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  // 固定随机数，这样测试可以在 Node 里算出同一道题的答案
  await page.addInitScript(`Math.random = (${MULBERRY})(${SEED}); localStorage.clear();`);
  await page.goto('file://' + INDEX);

  await page.waitForSelector('#readyBtn', { state: 'visible' });
  assert.equal(await page.locator('.cell').count(), 36, '简单难度是 6×6');
  await page.click('#readyBtn');

  const puzzle = Core.generate('easy', Core.mulberry32(SEED));
  const cells = page.locator('.cell');

  // 1) 点击循环：空 → 标记 → 糖 → 空
  await cells.nth(0).click();
  assert.ok(await cells.nth(0).evaluate((c) => c.classList.contains('s1')));
  await cells.nth(0).click();
  assert.ok(await cells.nth(0).evaluate((c) => c.classList.contains('s2')));
  await cells.nth(0).click();
  assert.ok(await cells.nth(0).evaluate((c) => !c.classList.contains('s1') && !c.classList.contains('s2')));

  // 2) 冲突高亮 + 撤销
  const a = puzzle.solution[0];
  await cells.nth(a).click(); await cells.nth(a).click();
  await cells.nth(a + (a % 6 < 5 ? 1 : -1)).click(); await cells.nth(a + (a % 6 < 5 ? 1 : -1)).click();
  assert.ok(await page.locator('.cell.bad').count() >= 2, '相邻的两颗糖要标红');
  await page.click('#resetBtn');
  assert.equal(await page.locator('.cell.s2').count(), 0);
  await page.click('#undoBtn');
  assert.ok((await page.locator('.cell.s2').count()) >= 2, '撤销恢复清空前的状态');
  await page.click('#resetBtn');

  // 3) 提示：指向唯一解里的格子
  await page.click('#hintBtn');
  const hinted = await page.locator('.cell.hint').first().getAttribute('data-i');
  assert.ok(puzzle.solution.some((c, r) => r * 6 + c === Number(hinted)), '提示格有糖');
  assert.equal(await page.locator('#hintBadge').textContent(), '2');

  // 4) 按唯一解放糖 → 胜利
  for (let r = 0; r < 6; r++) {
    const i = r * 6 + puzzle.solution[r];
    await cells.nth(i).click(); await cells.nth(i).click();
  }
  await page.waitForSelector('#scrim.open', { timeout: 8000 });
  assert.match(await page.locator('#dTitle').textContent(), /糖果全找到/);
  const rec = await page.evaluate(() => JSON.parse(localStorage.getItem('yibonbon.web.v1')).records.easy);
  assert.equal(rec.wins, 1);

  // 5) 切换难度
  await page.click('#dActions button:first-child');
  await page.click('#chips .chip:nth-child(3)');
  await page.waitForSelector('#readyBtn', { state: 'visible', timeout: 20000 });
  assert.equal(await page.locator('.cell').count(), 100);

  assert.deepEqual(errors, [], '页面不应有报错');
  await browser.close();
  console.log('ui ok');
})().catch((e) => { console.error(e); process.exit(1); });
