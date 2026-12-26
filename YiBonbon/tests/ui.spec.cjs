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
  await page.focus('#readyBtn');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.locator('.cell:focus').count(), 0, '开始前不能进入遮罩下的棋盘');
  await page.focus('#readyBtn');
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  assert.equal(await page.locator('.cell.s1').count(), 0, '按住回车开始游戏不应顺带标记第一格');
  await page.focus('#readyBtn');  // 淡出中的遮罩不应再接收焦点
  assert.equal(await page.locator('.cell:focus').getAttribute('data-i'), '0');

  const puzzle = Core.generate('easy', Core.mulberry32(SEED));
  const cells = page.locator('.cell');

  // 关闭菜单或从菜单打开的对话框后，焦点应回到菜单按钮
  await page.focus('#paletteBtn');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('.swatch[aria-checked="true"]:focus').count(), 1);
  await page.keyboard.press('h');
  assert.equal(await page.locator('#hintBadge').textContent(), '3');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#paletteBtn:focus').count(), 1);
  await page.click('#menuBtn');
  await page.keyboard.press('r');
  assert.equal(await page.locator('[data-act="help"]:focus').count(), 1);
  assert.equal(await page.locator('#grid').evaluate(el => el.inert), false);
  await page.keyboard.press('Escape');
  await page.focus('[data-act="help"]');
  assert.equal(await page.locator('#menuBtn:focus').count(), 1);
  await page.keyboard.press('Enter');
  await page.click('[data-act="help"]');
  await page.waitForSelector('#dActions button:focus');
  await page.keyboard.press('Escape');
  await page.focus('#dActions button');
  assert.equal(await page.locator('#menuBtn:focus').count(), 1);

  // 点击面板标题后焦点会落到页面，面板仍开着，不能误触棋盘快捷键
  await page.click('#paletteBtn');
  await page.click('#palettePop h3');
  await page.keyboard.press('h');
  assert.equal(await page.locator('#hintBadge').textContent(), '3');
  await page.keyboard.press('r');
  assert.equal(await page.locator('#grid').evaluate(el => el.inert), false);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#paletteBtn:focus').count(), 1, '从面板标题按 Esc 也应回到配色按钮');

  // Tab 离开菜单时收起浮层，不抢回焦点
  await page.click('#menuBtn');
  await page.focus('[data-act="clear"]');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('#hintBtn:focus').count(), 1);
  assert.equal(await page.locator('#menuBtn').getAttribute('aria-expanded'), 'false');

  // 打开确认框的同一次按键不能再触发清除
  await page.click('#menuBtn');
  await page.focus('[data-act="clear"]');
  await page.keyboard.down('Enter');
  await page.waitForSelector('#dActions button:focus');
  assert.equal(await page.locator('#dActions button:first-child:focus').count(), 1, '默认聚焦取消');
  await page.focus('#dActions .filled');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  assert.equal(await page.locator('#scrim.open').count(), 1);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#menuBtn:focus').count(), 1);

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
  const tabCell = page.locator('.cell[tabindex="0"]');
  assert.equal(await tabCell.getAttribute('data-i'), String(a));
  await page.keyboard.press('ArrowDown');
  assert.equal(await tabCell.getAttribute('data-i'), String(a + 6));
  await cells.nth(a + (a % 6 < 5 ? 1 : -1)).click(); await cells.nth(a + (a % 6 < 5 ? 1 : -1)).click();
  assert.ok(await page.locator('.cell.bad').count() >= 2, '相邻的两颗糖要标红');
  await cells.nth(35).click({ button: 'right' });
  await page.click('#undoBtn');
  await page.click('#hintBtn');
  assert.equal(await page.locator('#hintBadge').textContent(), '3', '只改标记再撤销，冲突仍阻止使用提示');
  await page.click('#resetBtn');
  assert.equal(await page.locator('.cell.s2').count(), 0);
  await page.click('#undoBtn');
  assert.equal(await page.locator('.cell.s2.bad').count(), 2, '撤销清空后恢复糖果和冲突');
  await page.click('#resetBtn');

  // 3) 提示：指向唯一解里的格子
  await page.click('#hintBtn');
  const hinted = await page.locator('.cell.hint').first().getAttribute('data-i');
  assert.equal(await tabCell.getAttribute('data-i'), hinted, 'Tab 应回到提示格');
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

  // 整分钟前不足一毫秒通关，棋盘、成绩和结算应显示同一秒
  await page.reload();
  await page.waitForSelector('#readyBtn');
  const elapsed = await page.evaluate(({ n, solution }) => {
    let now = 0;
    performance.now = () => now;
    document.querySelector('#readyBtn').click();
    now = 59999.75;
    const cells = document.querySelectorAll('.cell');
    solution.forEach((x, r) => {
      const c = cells[r * n + x];
      c.click(); c.click();
    });
    return [document.querySelector('#time').textContent, JSON.parse(localStorage.getItem('yibonbon.web.v1')).records.easy.time];
  }, puzzle);
  assert.deepEqual(elapsed, ['00:59', 59999]);
  assert.equal(await page.locator('.result strong').first().textContent(), '00:59');

  // 另一页已写入成绩，但 storage 事件还未送达时通关，不能用旧快照覆盖它
  await page.reload();
  await page.click('#readyBtn');
  const records = await page.evaluate(({ n, solution }) => {
    const key = 'yibonbon.web.v1';
    const records = { easy: { time: 0, wins: 3 }, hard: { time: 12345, wins: 2 } };
    localStorage.setItem(key, JSON.stringify({ records }));
    const cells = document.querySelectorAll('.cell');
    solution.forEach((x, r) => {
      const c = cells[r * n + x];
      c.click(); c.click();
    });
    return JSON.parse(localStorage.getItem(key)).records;
  }, puzzle);
  assert.deepEqual(records, { easy: { time: 0, wins: 4 }, hard: { time: 12345, wins: 2 } });
  await page.waitForSelector('#scrim.open');

  // 5) 切换难度
  await page.click('#dActions button:first-child');
  await page.click('#chips .chip:nth-child(3)');
  await page.waitForSelector('#readyBtn', { state: 'visible', timeout: 20000 });
  assert.equal(await page.locator('.cell').count(), 100);

  // 开始前按 R 换题后，仍可直接用键盘开始
  await page.waitForSelector('#readyBtn:focus');
  await page.keyboard.press('r');
  await page.waitForSelector('#readyBtn:focus');

  // 出题期间主动移走的焦点不应被抢回
  await page.evaluate(() => {
    document.querySelector('#restartBtn').click();
    document.querySelector('#menuBtn').click();
    document.querySelector('[data-act="help"]').focus();
  });
  await page.waitForSelector('#readyBtn');
  await page.waitForTimeout(100);
  assert.equal(await page.locator('[data-act="help"]:focus').count(), 1);

  // 6) 通关动画期间，结算不能覆盖菜单、确认框或读取已清除的成绩
  for (const action of ['menu', 'confirm', 'clear']) {
    await page.reload();
    await page.click('#readyBtn');
    await page.evaluate(({ n, solution, action }) => {
      const cells = document.querySelectorAll('.cell');
      solution.forEach((x, r) => {
        const c = cells[r * n + x];
        c.click(); c.click();
      });
      document.querySelector('#menuBtn').click();
      if (action === 'menu') return;
      document.querySelector('[data-act="clear"]').click();
      if (action === 'clear') document.querySelector('#dActions .filled').click();
    }, { ...puzzle, action });
    await page.waitForTimeout(1800);  // 等待 6×6 结算回调（1540 ms）
    assert.equal(await page.locator('#scrim.open').count(), action === 'confirm' ? 1 : 0);
    if (action === 'menu') assert.equal(await page.locator('[data-act="help"]:focus').count(), 1);
    if (action === 'confirm') assert.equal(await page.locator('#dTitle').textContent(), '清除记录');
  }

  // 旧页面切换主题不能恢复另一页已清除的成绩
  const other = await ctx.newPage();
  await other.goto('file://' + INDEX);
  await other.click('#menuBtn');
  await other.click('[data-act="clear"]');
  await other.click('#dActions .filled');
  await page.keyboard.press('Escape');
  await page.click('#themeBtn');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('yibonbon.web.v1')).records), {});
  await page.click('#menuBtn');
  await page.click('[data-act="records"]');
  assert.equal(await page.locator('.rec-row .v b').count(), 0);

  // 读取失败不等于没有存档；此时修改设置不能用默认值覆盖已有成绩。
  await page.reload();
  const saved = await page.evaluate(() => {
    const key = 'yibonbon.web.v1';
    const value = JSON.stringify({ records: { easy: { time: 1234, wins: 5 } } });
    localStorage.setItem(key, value);
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = () => { throw new Error('read failed'); };
    document.querySelector('#themeBtn').click();
    Storage.prototype.getItem = get;
    return localStorage.getItem(key) === value;
  });
  assert.ok(saved, '读取失败时保留原存档');

  async function finishEasy() {
    await page.click('#readyBtn');
    const reg = await cells.evaluateAll(list => list.map(c => Number(c.style.getPropertyValue('--rc').match(/\d+/)[0])));
    await page.evaluate(({ n, solution }) => {
      const cells = document.querySelectorAll('.cell');
      solution.forEach((x, r) => {
        const c = cells[r * n + x];
        c.click(); c.click();
      });
    }, { n: 6, solution: Core.findSolution(6, reg) });
  }

  // 第一次结算读不到存档，第二次恢复时只补记本页的通关，不覆盖原有成绩。
  await page.reload();
  const restoreRead = await page.evaluateHandle(() => {
    const key = 'yibonbon.web.v1';
    localStorage.setItem(key, JSON.stringify({ records: {
      easy: { time: 0, wins: 5 }, hard: { time: 6789, wins: 3 },
    } }));
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = () => { throw new Error('read failed'); };
    return () => { Storage.prototype.getItem = get; };
  });
  await finishEasy();
  await restoreRead.evaluate(restore => restore());
  await page.click('#restartBtn');
  // 恢复读取后不必再通关一次；反复查看不应重复补记。
  for (let i = 0; i < 2; i++) {
    await page.click('#menuBtn');
    await page.click('[data-act="records"]');
    assert.deepEqual(await page.locator('.rec-row .v b:last-child').allTextContents(), ['6', '3']);
    await page.keyboard.press('Escape');
  }
  await finishEasy();
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('yibonbon.web.v1')).records), {
    easy: { time: 0, wins: 7 }, hard: { time: 6789, wins: 3 },
  });

  // 无法持久化时，连续通关仍应累计本页的成绩
  await page.reload();
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('quota'); }; });
  for (let wins = 1; wins <= 2; wins++) {
    await finishEasy();
    await page.waitForSelector('#scrim.open');
    assert.equal(await page.locator('.result strong').last().textContent(), String(wins));
    if (wins === 1) {
      // 另一页只更改设置，不能丢掉本页未能写入的第一次通关。
      await page.evaluate(() => {
        addEventListener('storage', () => { window.themeSaved = true; }, { once: true });
      });
      await other.click('#themeBtn');
      await page.waitForFunction(() => window.themeSaved);
      await page.click('#dActions .filled');
    }
  }
  await other.close();

  // 页面隐藏时开始不计时；恢复后只累计可见且没有弹窗的时间
  await page.reload();
  await page.waitForSelector('#readyBtn');
  const times = await page.evaluate(() => {
    let now = 0, hidden = true;
    performance.now = () => now;
    Object.defineProperty(document, 'hidden', { get: () => hidden });
    const visibility = value => {
      hidden = value;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    document.querySelector('#readyBtn').click();
    now = 5000; visibility(false);
    now = 6500; visibility(true);
    const clock = document.querySelector('#time');
    const first = clock.textContent;
    now = 9000; visibility(false);
    document.querySelector('#menuBtn').click();
    document.querySelector('[data-act="help"]').click();
    now = 15000; document.querySelector('#dActions button').click();
    now = 15800; visibility(true);
    return [first, clock.textContent];
  });
  assert.deepEqual(times, ['00:01', '00:02']);

  // 矮屏上读到帮助末尾，重新打开应从标题开始。
  await page.reload();
  await page.setViewportSize({ width: 600, height: 320 });
  for (let i = 0; i < 2; i++) {
    await page.click('#menuBtn');
    await page.click('[data-act="help"]');
    const dialog = page.locator('.dialog');
    assert.equal(await dialog.evaluate(d => d.scrollTop), 0, '打开帮助应回到顶部');
    assert.ok(await dialog.evaluate(d => { d.scrollTop = d.scrollHeight; return d.scrollTop > 0; }));
    await page.keyboard.press('Escape');
  }

  // 矮屏上浮层不能超出视口，最后一项可滚动到可见范围。
  await page.setViewportSize({ width: 600, height: 210 });
  for (const id of ['menu', 'palette']) {
    await page.click(`#${id}Btn`);
    const pop = page.locator(`#${id}Pop`);
    assert.ok(await pop.evaluate(el => el.offsetTop + el.offsetHeight <= innerHeight));
    const last = pop.locator('button').last();
    await last.scrollIntoViewIfNeeded();
    assert.ok(await last.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
    await page.keyboard.press('Escape');
  }

  // 窄屏提示条应使用整行宽度，而不是被 left: 50% 限制在半屏
  await page.setViewportSize({ width: 375, height: 740 });
  await page.reload();
  await page.click('#readyBtn');
  await page.click('#hintBtn');
  assert.ok(await page.locator('#snack').evaluate(el => el.offsetWidth > innerWidth * .8));

  // theme-color 应立即对应当前主题，不能停在过渡前的旧色
  for (let i = 0; i < 2; i++) {
    await page.click('#themeBtn');
    assert.ok(await page.evaluate(() => document.querySelector('meta[name="theme-color"]').content
      === getComputedStyle(document.documentElement).getPropertyValue('--surface').trim()));
  }

  assert.equal(await page.locator('#time').getAttribute('aria-live'), 'off', '计时不应逐秒播报');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await page.locator('.cell').last().evaluate(c => {
    c.parentElement.classList.add('deal');
    return getComputedStyle(c).animationDelay;
  }), '0s', '减弱动态效果时不应逐格延迟');
  for (const id of ['menu', 'palette']) {
    await page.click(`#${id}Btn`);
    assert.equal(await page.locator(`#${id}Pop button:focus`).count(), 1, '减弱动态效果时浮层应获得焦点');
    await page.keyboard.press('Escape');
  }
  await page.click('#menuBtn');
  await page.click('[data-act="help"]');
  assert.equal(await page.locator('#dActions button:focus').count(), 1, '减弱动态效果时对话框应获得焦点');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: null });

  // 从对话框内拖到遮罩上松手不应关闭；直接点遮罩仍然关闭
  await page.click('#menuBtn');
  await page.click('[data-act="help"]');
  await page.waitForTimeout(350);
  const heading = await page.locator('#dTitle').boundingBox();
  await page.mouse.move(heading.x + heading.width / 2, heading.y + heading.height / 2);
  await page.mouse.down();
  await page.mouse.move(5, 5);
  await page.mouse.up();
  assert.equal(await page.locator('#scrim.open').count(), 1);
  await page.mouse.click(5, 5);
  assert.equal(await page.locator('#scrim.open').count(), 0);

  // 还没按提示放糖就再看一次，不应重复扣次数
  await page.reload();
  await page.click('#readyBtn');
  await page.click('#hintBtn');
  await page.click('#hintBtn');
  assert.equal(await page.locator('#hintBadge').textContent(), '2');

  assert.deepEqual(errors, [], '页面不应有报错');
  await browser.close();
  console.log('ui ok');
})().catch((e) => { console.error(e); process.exit(1); });
