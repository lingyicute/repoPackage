'use strict';
// 纯逻辑回归测试：从 index.html 里截取 CORE-START … CORE-END 之间的代码单独执行。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const match = html.match(/\/\* ===== CORE-START[\s\S]*?\/\* ===== CORE-END ===== \*\//);
assert.ok(match, 'index.html 中找不到 CORE 区块');
const core = vm.runInNewContext(
  `${match[0]}\n({ DIRS, CONFIGS, FOOD_POINTS, BONUS_POINTS, BONUS_EVERY, canTurn, tickMs, createGame, stepGame, pickFreeCell })`,
  {}
);
const { DIRS, CONFIGS, canTurn, tickMs, createGame, stepGame, pickFreeCell } = core;
const plain = value => JSON.parse(JSON.stringify(value)); // vm 里创建的对象原型不同，比较前先“洗”一遍
const seeded = () => { let s = 12345; return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; };
const mini = (extra = {}) => ({ label: 't', size: 5, base: 100, min: 50, accel: 1, mult: 1, ...extra });
const running = game => { game.status = 'running'; return game; };

test('提供四档难度，且难度单调递增', () => {
  const keys = Object.keys(CONFIGS);
  assert.deepEqual(plain(keys), ['easy', 'medium', 'hard', 'expert']);
  for (let i = 1; i < keys.length; i++) {
    const a = CONFIGS[keys[i - 1]], b = CONFIGS[keys[i]];
    assert.ok(b.size > a.size && b.base < a.base && b.min < a.min && b.mult > a.mult);
  }
});

test('初始蛇长 3，朝右，食物不压在蛇身上', () => {
  for (const config of Object.values(CONFIGS)) {
    const game = createGame(config, seeded());
    assert.equal(game.snake.length, 3);
    assert.equal(game.dir, DIRS.right);
    assert.ok(!game.snake.some(p => p.x === game.food.x && p.y === game.food.y));
  }
});

test('撞墙会死（四个方向）', () => {
  for (const [name, dir] of Object.entries(DIRS)) {
    const game = running(createGame(mini(), seeded()));
    game.snake = { up: [{ x: 2, y: 0 }, { x: 2, y: 1 }], down: [{ x: 2, y: 4 }, { x: 2, y: 3 }], left: [{ x: 0, y: 2 }, { x: 1, y: 2 }], right: [{ x: 4, y: 2 }, { x: 3, y: 2 }] }[name];
    game.dir = dir;
    game.food = { x: 2, y: 2 };
    const event = stepGame(game, null, seeded());
    assert.equal(event.type, 'die', name);
    assert.equal(event.cause, 'wall');
    assert.equal(game.status, 'dead');
  }
});

test('撞墙这一步也要扣除奖励星的剩余时间', () => {
  for (const remainingMs of [100, 101]) {
    const game = running(createGame(mini(), seeded()));
    game.snake = [{ x: 4, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 2 }];
    game.food = { x: 0, y: 0 };
    game.bonus = { x: 1, y: 1, remainingMs };
    assert.equal(stepGame(game).cause, 'wall');
    if (remainingMs === 100) assert.equal(game.bonus, null);
    else assert.equal(game.bonus.remainingMs, 1);
  }
});

test('不能掉头，也不能原地“转向”', () => {
  assert.equal(canTurn(DIRS.right, DIRS.left), false);
  assert.equal(canTurn(DIRS.right, DIRS.right), false);
  assert.equal(canTurn(DIRS.right, DIRS.up), true);
  const game = running(createGame(mini(), seeded()));
  stepGame(game, DIRS.left, seeded());
  assert.equal(game.dir, DIRS.right);
});

test('吃到食物：变长、加分（乘以倍率）、刷新食物', () => {
  const game = running(createGame(mini({ mult: 3 }), seeded()));
  const head = game.snake[0];
  game.food = { x: head.x + 1, y: head.y };
  const event = stepGame(game, null, seeded());
  assert.equal(event.type, 'eat');
  assert.equal(event.points, 30);
  assert.equal(game.score, 30);
  assert.equal(game.snake.length, 4);
  assert.equal(game.eaten, 1);
  assert.notDeepEqual(plain(game.food), { x: head.x + 1, y: head.y });
});

test('没吃东西时长度不变，身体整体前移', () => {
  const game = running(createGame(mini({ size: 9 }), seeded()));
  game.food = { x: 0, y: 0 };
  const before = game.snake.map(p => ({ ...p }));
  stepGame(game, null, seeded());
  assert.equal(game.snake.length, before.length);
  assert.deepEqual(plain(game.snake[1]), before[0]);
  assert.deepEqual(plain(game.snake[0]), { x: before[0].x + 1, y: before[0].y });
});

test('咬到自己会死；追着自己的尾巴走则安全', () => {
  const game = running(createGame(mini(), seeded()));
  game.snake = [{ x: 2, y: 2 }, { x: 2, y: 3 }, { x: 1, y: 3 }, { x: 1, y: 2 }, { x: 1, y: 1 }];
  game.dir = DIRS.up; game.food = { x: 4, y: 4 };
  const bite = stepGame(game, DIRS.left, seeded()); // 撞到 (1,2)
  assert.equal(bite.type, 'die');
  assert.equal(bite.cause, 'self');

  const chase = running(createGame(mini(), seeded()));
  chase.snake = [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 2 }, { x: 1, y: 2 }];
  chase.dir = DIRS.left; chase.food = { x: 4, y: 4 };
  const ok = stepGame(chase, DIRS.down, seeded()); // 走进正好让出的尾巴格 (1,2)
  assert.equal(ok.type, 'move');
  assert.equal(chase.status, 'running');
});

test('速度随食物增多而加快，且不低于下限', () => {
  const config = CONFIGS.easy;
  assert.equal(tickMs(config, 0), config.base);
  assert.ok(tickMs(config, 10) < tickMs(config, 0));
  assert.equal(tickMs(config, 10000), config.min);
});

test('每吃 5 个食物出现一颗会消失的奖励星，吃到得 50 × 倍率', () => {
  const game = running(createGame(mini({ size: 20, mult: 2 }), seeded()));
  for (let i = 0; i < 5; i++) {
    const head = game.snake[0];
    game.food = { x: head.x + 1, y: head.y };
    stepGame(game, null, seeded());
  }
  assert.ok(game.bonus, '应出现奖励星');
  const head = game.snake[0];
  game.bonus = { x: head.x + 1, y: head.y, remainingMs: 500 };
  const event = stepGame(game, null, seeded());
  assert.equal(event.type, 'bonus');
  assert.equal(event.points, 100);
  assert.equal(game.bonus, null);

  // 超时消失
  const g2 = running(createGame(mini({ size: 20 }), seeded()));
  g2.food = { x: 0, y: 0 };
  g2.bonus = { x: 19, y: 19, remainingMs: 200 };
  stepGame(g2, null, seeded()); assert.ok(g2.bonus);
  stepGame(g2, null, seeded()); assert.equal(g2.bonus, null);
});

test('奖励星按游戏时间计时，加速后仍保留七秒', () => {
  const game = running(createGame(mini({ size: 200 }), seeded()));
  const rng = () => 0;
  for (let i = 0; i < 6; i++) {
    const head = game.snake[0];
    game.food = { x: head.x + 1, y: head.y };
    stepGame(game, null, rng);
  }
  // 第五个苹果刷星，95 ms 后吃到第六个，此后每步 94 ms。
  for (let i = 0; i < 73; i++) stepGame(game, null, rng);
  assert.ok(game.bonus, '6957 ms 时奖励星仍在');
  stepGame(game, null, rng);
  assert.equal(game.bonus, null);
});

test('到达奖励星时若已超过七秒，不加分也不增长', () => {
  const game = running(createGame(mini({ size: 200, base: 96, accel: 0 }), seeded()));
  game.eaten = 4;
  game.food = { x: game.snake[0].x + 1, y: game.snake[0].y };
  stepGame(game, null, () => 0);
  game.bonus.x = game.snake[0].x + 73;
  game.bonus.y = game.snake[0].y;
  for (let i = 0; i < 72; i++) stepGame(game, null);
  assert.ok(game.bonus);
  assert.equal(stepGame(game, null).type, 'move'); // 7008 ms
  assert.equal(game.bonus, null);
  assert.equal(game.score, 10);
  assert.equal(game.snake.length, 4);
});

test('食物和奖励星永远不会刷在蛇身上', () => {
  const rng = seeded();
  const game = running(createGame(mini({ size: 6 }), rng));
  for (let i = 0; i < 200; i++) {
    const cell = pickFreeCell(game, rng);
    assert.ok(cell);
    assert.ok(!game.snake.some(p => p.x === cell.x && p.y === cell.y));
  }
});

test('蛇占满棋盘即通关', () => {
  const game = running(createGame(mini({ size: 2 }), seeded()));
  game.snake = [{ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 }];
  game.dir = DIRS.down; game.food = { x: 1, y: 1 };
  // 向右吃到 (1,1)，蛇长变为 4 = 2×2
  const event = stepGame(game, DIRS.right, seeded());
  assert.equal(event.type, 'win');
  assert.equal(event.ateBonus, false);
  assert.equal(game.status, 'won');
  assert.equal(game.food, null);
});

test('吃奖励星通关时保留奖励标记和得分', () => {
  const game = running(createGame(mini({ size: 3, mult: 2 }), seeded()));
  game.snake = [{ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 },
    { x: 2, y: 1 }, { x: 2, y: 2 }, { x: 1, y: 2 }, { x: 0, y: 2 }];
  game.food = null;
  game.bonus = { x: 2, y: 0, remainingMs: 200 };
  const event = stepGame(game);
  assert.equal(event.type, 'win');
  assert.equal(event.ateBonus, true);
  assert.equal(event.points, 100);
  assert.equal(game.bonusEaten, 1);
});

test('随机对局：蛇永远不越界、不自重叠、长度与得分一致', () => {
  const rng = seeded();
  const dirs = Object.values(DIRS);
  for (let round = 0; round < 40; round++) {
    const game = running(createGame(mini({ size: 8, mult: 2 }), rng));
    for (let i = 0; i < 400 && game.status === 'running'; i++) {
      stepGame(game, rng() < .3 ? dirs[Math.floor(rng() * 4)] : null, rng);
      const seen = new Set();
      for (const p of game.snake) {
        assert.ok(p.x >= 0 && p.y >= 0 && p.x < 8 && p.y < 8);
        const k = p.y * 8 + p.x;
        assert.ok(!seen.has(k)); seen.add(k);
      }
      assert.equal(game.snake.length, 3 + game.eaten + game.bonusEaten);
    }
  }
});

test('奖励星占住最后一个空格时，它消失后食物会补出来（不会永远没有食物）', () => {
  // 3×3 棋盘：蛇长 7，食物在 (2,0)，奖励星在 (1,1)。吃掉食物后唯一的空格被奖励星占着，食物暂时为 null。
  const game = running(createGame(mini({ size: 3 }), seeded()));
  game.snake = [{ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }, { x: 1, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 1 }];
  game.dir = DIRS.right;
  game.food = { x: 2, y: 0 };
  game.bonus = { x: 1, y: 1, remainingMs: 298 };
  assert.equal(stepGame(game, null, seeded()).type, 'eat');
  assert.equal(game.food, null);
  assert.ok(game.bonus);
  // 追着自己的尾巴向下走一步，奖励星超时消失，此时必须立刻补出食物。
  assert.equal(stepGame(game, DIRS.down, seeded()).type, 'move');
  assert.ok(game.bonus);
  assert.equal(stepGame(game, DIRS.down, seeded()).type, 'move');
  assert.equal(game.bonus, null);
  assert.ok(game.food, '奖励星消失后场上必须有食物');
  assert.ok(!game.snake.some(p => p.x === game.food.x && p.y === game.food.y));
});

test('随机对局：奖励星消失后，只要棋盘没满场上就一定有食物', () => {
  const rng = seeded();
  const dirs = Object.values(DIRS);
  for (let round = 0; round < 300; round++) {
    const game = running(createGame(mini({ size: 4 + (round % 3) }), rng));
    for (let i = 0; i < 1500 && game.status === 'running'; i++) {
      stepGame(game, dirs[Math.floor(rng() * 4)], rng);
      if (game.status === 'running' && !game.bonus) assert.ok(game.food, `round ${round} step ${i}`);
    }
  }
});

test('画面逻辑：重开会把“用时”立刻归零；非运行状态不再逐帧重绘', () => {
  assert.ok(/lastTimeSecond = -1; updateTime\(\);/.test(html), 'startNewGame 需要同步重置用时');
  assert.ok(/IDLE_DRAW_MS/.test(html), '待机/暂停时应降低重绘频率');
  assert.ok(!/ctx\.drawImage\(gridCanvas/.test(html), '棋盘底纹不应每帧 drawImage');
});

test('渲染：底纹是独立 canvas 层（不再 toDataURL）；蛇身折线只让头尾滑动，转角不被削斜', () => {
  assert.ok(!/toDataURL/.test(html), '底纹不应编码成 PNG data URL');
  assert.ok(/id="gridCanvas"/.test(html));
  assert.ok(!/backdrop-filter\s*:/.test(html), '吸顶栏/弹窗不应使用实时背景模糊');
  const draw = html.slice(html.indexOf('function drawSnake('), html.indexOf('function draw(now)'));
  const snake = [{ x: 2, y: 0 }, { x: 2, y: 1 }, { x: 1, y: 1 }];
  const tail = { x: 0, y: 1 };
  function bodyPath(steps, cells, prevTail, t = .5) {
    let path, body, highlight;
    const ctx = {
      beginPath() { path = []; },
      moveTo(x, y) { path.push([x, y]); }, lineTo(x, y) { path.push([x, y]); },
      stroke() { if (!body) body = path; else highlight = path; }, arc() {}, fill() {}
    };
    vm.runInNewContext(`${draw}\ndrawSnake(10, t);`, {
      ctx, t, palette: {}, game: { steps, snake: cells, dir: DIRS.up }, prevTail
    });
    assert.equal(highlight, body, '高光应直接复用身体路径');
    return body;
  }
  assert.deepEqual(bodyPath(1, snake, tail), [[25, 10], [25, 15], [10, 15]]);
  assert.deepEqual(bodyPath(1, [...snake, tail], null), [[25, 10], [25, 15], [5, 15]]);
  assert.deepEqual(bodyPath(0, snake, null), [[25, 5], [25, 15], [15, 15]]);
  const bend = { x: 1, y: 2 };
  assert.deepEqual(bodyPath(1, snake, bend, 0), [[25, 15], [15, 15], [15, 25]]);
  assert.deepEqual(bodyPath(1, snake, bend, 1), [[25, 5], [25, 15], [15, 15]]);
  const rows = Array.from({ length: 80 }, (_, i) => ({ x: i % 40 < 20 ? i % 20 : 19 - i % 20, y: Math.floor(i / 20) }));
  assert.deepEqual(bodyPath(1, rows, null), [[10, 5], [195, 5], [195, 15], [5, 15], [5, 25], [195, 25], [195, 35], [5, 35]]);
});

test('页面保持单文件、零网络依赖', () => {
  assert.ok(!/(src|href)=["']https?:\/\/(?!github\.com\/lingyicute)/.test(html), '不应引用远程资源');
  assert.ok(!/<script[^>]+src=/.test(html));
  assert.ok(!/\bfetch\(|XMLHttpRequest|sendBeacon/.test(html));
});

test('预绘制脚本与色板按钮的配色列表保持同步', () => {
  const early = html.match(/const accents = \[([^\]]*)\]/)[1].match(/'(\w+)'/g).map(s => s.slice(1, -1));
  const swatches = [...html.matchAll(/class="swatch"[^>]*data-accent="(\w+)"/g)].map(m => m[1]);
  assert.deepEqual(early, swatches);
});

test('简单难度直行五步撞墙，帧时间带小数时结算仍为整一秒', () => {
  const game = running(createGame(CONFIGS.easy, () => 0));
  const frameCode = html.slice(html.indexOf('const IDLE_DRAW_MS'), html.indexOf('/* ===== 特效'));
  const finish = html.slice(html.indexOf('function finishGame()'), html.indexOf('const won =', html.indexOf('function finishGame()')));
  const clock = vm.runInNewContext(`
    let elapsed = 0, acc = 0, lastFrame = .04, lastDraw = 0, dirty = true, paused = false;
    ${finish} }
    function tick() { if (stepGame(game).type === 'die') finishGame(); }
    ${frameCode}
    for (let i = 1; i <= 61; i++) frame(.04 + i * 16.67);
    elapsed;
  `, { game, stepGame, interval: () => 200, requestAnimationFrame() {}, updateTime() {}, draw() {}, prefersReducedMotion: () => true });
  assert.equal(game.cause, 'wall');
  assert.equal(clock, 1000);
});

test('空格按行均匀抽取，刚吃掉的苹果与蛇头只占一格', () => {
  const game = { size: 3, snake: [{ x: 1, y: 1 }, { x: 1, y: 0 }], bonus: { x: 2, y: 2 } };
  game.food = { ...game.snake[0] };
  const free = [0, 2, 3, 5, 6, 7];
  free.forEach((index, i) => {
    const cell = pickFreeCell(game, () => (i + .5) / free.length);
    assert.equal(cell.y * game.size + cell.x, index);
  });
  game.food = { x: 1, y: 2 };
  assert.deepEqual(plain(pickFreeCell(game, () => 1)), { x: 0, y: 2 });
  game.snake.push(...free.slice(0, -1).map(i => ({ x: i % 3, y: Math.floor(i / 3) })));
  assert.equal(pickFreeCell(game, () => assert.fail('满盘无需取随机数')), null);
});

test('棋盘滑动只跟踪发起手势的指针，别的手指按下、松开或取消都不打断', () => {
  const handlers = {};
  const target = { addEventListener(type, handler) { handlers[type] = handler; } };
  const turns = [];
  const code = html.slice(html.indexOf('let swipe = null;'), html.indexOf("els.modalLayer.addEventListener('click'"));
  vm.runInNewContext(code, { els: { shell: target }, window: target, DIRS, queueDirection: dir => turns.push(dir) });
  function send(type, pointerId, clientX, clientY) {
    handlers[type]({ pointerId, clientX, clientY, target: { closest: () => null } });
  }
  send('pointerdown', 1, 50, 50);
  send('pointerdown', 2, 80, 80);
  send('pointermove', 2, 80, 110);
  send('pointerup', 2);
  send('pointermove', 1, 50, 20);
  send('pointercancel', 3);
  send('pointermove', 1, 20, 20);
  send('pointercancel', 1);
  send('pointermove', 1, 20, 50);
  assert.deepEqual(turns, [DIRS.up, DIRS.left]);
});

test('结算按当前难度的得分步长计算破纪录还差多少分', () => {
  const banner = html.slice(html.indexOf('function recordBannerHTML'), html.indexOf('function showResult'));
  for (const config of Object.values(CONFIGS)) {
    const unit = core.FOOD_POINTS * config.mult;
    const game = { config, score: unit * 2 };
    for (const gap of [0, 3]) {
      const result = vm.runInNewContext(`${banner}\nrecordBannerHTML(false)`, {
        game, startBest: game.score + gap * unit, FOOD_POINTS: core.FOOD_POINTS, format: String
      });
      assert.ok(result.includes(`还差 ${(gap + 1) * unit} 分`), result);
    }
  }
});

test('其他标签页更新或清空纪录后，本页结算不覆盖新高分、不恢复旧纪录', () => {
  let saved = { easy: 10, hard: 90 };
  const localStorage = {
    getItem: () => JSON.stringify(saved),
    setItem: (_, value) => { saved = JSON.parse(value); }
  };
  const handlers = {};
  const game = { status: 'running', score: 20 };
  const storage = html.slice(html.indexOf('function loadJSON'), html.indexOf('function prefersReducedMotion'));
  const commit = html.slice(html.indexOf('function commitBest'), html.indexOf('function startRun'));
  const events = html.slice(html.indexOf("document.addEventListener('visibilitychange'"), html.indexOf("if (typeof ResizeObserver"));
  const finish = vm.runInNewContext(`
    ${storage}
    let bestScores = normalizeBestScores(saved), difficulty = 'easy', startBest = 10, recordNotified = false;
    ${commit}
    ${events}
    commitBest;
  `, { CONFIGS, game, saved, localStorage, STORAGE: { best: 'scores' }, updateStats() {}, saveProgress() {},
    document: { addEventListener() {} }, window: { addEventListener(type, handler) { handlers[type] = handler; } } });
  saved = { easy: 50, medium: 120, hard: 90, expert: 0 };
  handlers.storage?.({ key: 'scores', storageArea: localStorage });
  assert.equal(finish(), false);
  assert.equal(saved.easy, 50);
  game.score = 60;
  assert.equal(finish(), true);
  assert.equal(saved.medium, 120);
  saved = { easy: 0, medium: 0, hard: 0, expert: 0 };
  handlers.storage?.({ key: 'scores', storageArea: localStorage });
  finish();
  assert.deepEqual(saved, { easy: 60, medium: 0, hard: 0, expert: 0 });
});
