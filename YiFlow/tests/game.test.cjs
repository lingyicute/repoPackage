'use strict';
// 直接执行页面中的游戏逻辑，替换音效、界面和定时器。
const test = require('node:test');
const assert = require('node:assert/strict');
const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8');
const core = html.slice(html.indexOf('/* ===== CORE-START'), html.indexOf('/* ===== CORE-END'));
const game = html.slice(html.indexOf('let status ='), html.indexOf('function finishGame()'));

const keys = html.slice(html.indexOf('const KEY_DIRS'), html.indexOf('const CLEAR_DELAY_MS'));
const overlay = html.slice(html.indexOf('function syncOverlay()'), html.indexOf('function updateStats('));
const frames = html.slice(html.indexOf('function requestDraw()'), html.indexOf('/* ===== 特效'));

function play(scenario) {
  new Function('assert', `
    ${core}
    ${keys}
    let dirty, difficulty, next, framePending = false;
    const queue = [], requestAnimationFrame = fn => queue.push(fn);
    const draw = () => {}, AMBIENT_FRAME_MS = 30;
    ${frames}
    let now = 0;
    const performance = { now: () => now };
    const els = { overlay: {}, overlayIcon: {}, overlayTitle: {}, overlayHint: {}, overlayButton: {},
      pause: { classList: { toggle() {} }, setAttribute() {} }, shell: { classList: { toggle() {} } } };
    const CLEAR_DELAY_MS = 0, ICON_PLAY = '', ICON_PAUSE = '', ICON_TROPHY = '';
    ${overlay}
    const noop = () => {};
    const playTone = noop, playClear = noop, unlockAudio = noop, clearEffects = noop;
    let updateStats = noop, celebrate = noop;
    const syncDifficultyUI = noop, savePrefs = noop;
    const floatAt = noop, showToast = noop, updateTimeUI = noop, prefersReducedMotion = () => true;
    const clearTimeout = noop, setTimeout = fn => { next = fn; };
    ${game}
    startNewGame('easy'); beginRun();
    ${scenario}
  `)(assert);
}

test('换题后本关不计一气呵成，下一关恢复正常', () => {
  play(`
    run.combo = 2;
    skipLevel();
    assert.equal(run.combo, 0);
    const time = run.timeLeft;
    win();
    assert.equal(run.flawless, 0);
    assert.equal(run.combo, 0);
    assert.equal(run.timeLeft, time + run.config.gain);
    next(); win();
    assert.equal(run.flawless, 1);
    assert.equal(run.combo, 1);
  `);
});

for (const action of ['undo()', 'resetLevel()', 'setPaused(true)']) {
  test(`拖动中执行 ${action} 不残留笔迹或继续响应旧指针`, () => {
    play(`
      startAt(0);
      dragging = true; activePointer = 3; partial = { x: 100, y: 200 };
      boardRect = { left: 0, top: 0, width: BOARD, height: BOARD };
      ${action};
      onPointerMove({ pointerId: 3, clientX: 100, clientY: 200 });
      assert.equal(partial, null);
      assert.equal(activePointer, null);
      assert.equal(dragging, false);
    `);
  });
}

test('进入死路时立即标记撤销按钮，困难模式只在无路可走时提醒', () => {
  play(`
    // 0 接一个三角环和一条尾巴；先走尾巴就回不来了。
    level.puzzle = buildPuzzle({ cols: 3 }, [[0, 3], [3, 4], [4, 0], [0, 1], [1, 2]]);
    let attention;
    updateStats = () => { attention = level.dead; };
    startAt(0);
    const walk = to => move(level.puzzle.adj[level.cur].find(a => a.to === to).e, to);
    walk(1); assert.equal(attention, true);
    undo(); assert.equal(attention, false);
    run.config = CONFIGS.hard;
    walk(1); assert.equal(attention, false);
    walk(2); assert.equal(attention, true);
  `);
});

test('快速抬笔时补齐最后一段，取消手势或其他指针抬起时不补画', () => {
  play(`
    level.puzzle = buildPuzzle({ cols: 3 }, [[0, 1], [1, 2]]);
    startAt(0);
    const target = level.puzzle.verts[2];
    const up = { type: 'pointerup', pointerId: 7, clientX: target.x, clientY: target.y };
    for (const type of ['pointercancel', 'lostpointercapture', 'pointerup']) {
      dragging = true; activePointer = 7;
      boardRect = { left: 0, top: 0, width: BOARD, height: BOARD };
      onPointerUp({ ...up, pointerId: 8 });
      assert.equal(activePointer, 7);
      onPointerUp({ ...up, type });
      assert.equal(level.stack.length, type === 'pointerup' ? 2 : 0);
      assert.equal(activePointer, null);
    }
  `);
});

for (const action of ['undo()', 'resetLevel()']) {
  test(`只落笔就执行 ${action} 也不算一气呵成`, () => {
    play(`
      run.combo = 2;
      startAt(0);
      ${action};
      assert.equal(level.cur, -1);
      win();
      assert.equal(run.flawless, 0);
      assert.equal(run.combo, 0);
    `);
  });
}

test('空棋盘上的撤销和重置不影响一气呵成', () => {
  play(`
    undo(); resetLevel(); win();
    assert.equal(run.flawless, 1);
  `);
});

test('过关浮字只显示倒计时实际增加的整秒数', () => {
  play(`
    const cap = timeLimit(run.config);
    let shown;
    celebrate = (_, seconds) => { shown = seconds; };
    for (const left of [cap - 20.5, cap - 3.5, cap - .2, cap]) {
      run.timeLeft = left;
      win();
      assert.equal(run.timeLeft, Math.min(cap, left + run.config.gain + FLAWLESS_SECONDS));
      assert.equal(shown, Math.ceil(run.timeLeft) - Math.ceil(left));
      next();
    }
  `);
});

test('静止时合并重绘请求，计时中只保留一个动画循环', () => {
  play(`
    startNewGame('easy');
    requestDraw(); requestDraw();
    assert.equal(queue.length, 1);
    queue.shift()(100);
    assert.equal(queue.length, 0);
    now = 150; beginRun();
    queue.shift()(200);
    requestDraw();
    assert.equal(queue.length, 1);
    setPaused(true);
    queue.shift()(300);
    assert.equal(queue.length, 0);
    requestDraw();
    queue.shift()(400);
    assert.equal(queue.length, 0);
    now = 5000; setPaused(false);
    queue.shift()(5010);
    assert.ok(Math.abs(level.elapsed - .06) < 1e-9);
    assert.equal(queue.length, 1);
  `);
});

test('难度存档只接受已有难度名', () => {
  const init = html.slice(html.indexOf('let difficulty ='), html.indexOf('function savePrefs()'));
  const read = new Function('prefs', `${core}\n${init}\nreturn difficulty;`);
  for (const difficulty of ['medium', 'hard', 'expert']) assert.equal(read({ difficulty }), difficulty);
  for (const difficulty of ['constructor', '__proto__', ['hard'], {}, null]) {
    assert.equal(read({ difficulty }), 'easy');
  }
});

test('拖动中滚动或缩放后使用新棋盘位置，连续移动复用矩形', () => {
  const resize = html.slice(html.indexOf('function resizeCanvas()'), html.indexOf('function pathPoints()'));
  play(`
    ${resize}
    const window = { devicePixelRatio: 1 }, MAX_DPR = 2;
    let reads = 0;
    let rect = { left: 0, top: 0, width: 400, height: 400 };
    els.canvas = { getBoundingClientRect() { reads++; return rect; } };
    dragging = true;
    const point = { clientX: 100, clientY: 200 };
    assert.deepEqual(toLogical(point), { x: 250, y: 500 });
    rect = { ...rect, top: 100 };
    invalidateBoardRect();
    assert.deepEqual(toLogical(point), { x: 250, y: 250 });
    toLogical(point);
    assert.equal(reads, 2);
    rect = { ...rect, width: 200, height: 200 };
    resizeCanvas();
    assert.deepEqual(toLogical(point), { x: 500, y: 500 });
    assert.equal(reads, 3);
  `);
});

test('八向岔路能用键盘逐条选线，斜向键不会误走横竖线', () => {
  play(`
    run.config = CONFIGS.expert;
    const dirs = ['7', 'ArrowUp', '9', 'ArrowLeft', null, 'ArrowRight', '1', 'ArrowDown', '3'];
    level.puzzle = buildPuzzle({ cols: 3 }, dirs.flatMap((key, v) => key ? [[4, v]] : []));
    startAt(4);
    dirs.forEach((key, v) => {
      if (!key) return;
      keyMove(...KEY_DIRS[key]);
      assert.equal(level.cur, v);
      if (v === 1) { keyMove(...KEY_DIRS['3']); assert.equal(level.cur, 1); }
      undo();
    });
  `);
});
