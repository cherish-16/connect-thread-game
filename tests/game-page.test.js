// tests/game-page.test.js
// 用 Node 模拟微信小程序 Page/wx 环境，验证游戏页的触摸交互能真正连线并过关。
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { Engine } = require('../game/engine.js');
const generator = require('../game/generator.js');

function createCtx() {
  return {
    scale() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
    arc() {}, arcTo() {}, closePath() {}, fill() {}, stroke() {}, save() {},
    restore() {}, setLineDash() {}, fillText() {},
  };
}

function loadGamePage() {
  let pageDef = null;
  global.Page = (def) => { pageDef = def; };
  global.wx = {
    createSelectorQuery() {
      const self = { in() { return self; }, select() { return self; }, fields() { return self; }, boundingClientRect() { return self; } };
      self.exec = (cb) => cb([
        { node: { getContext: () => createCtx(), width: 0, height: 0 }, width: 600, height: 600 },
        { left: 0, top: 0 },
      ]);
      return self;
    },
    getWindowInfo: () => ({ pixelRatio: 1 }),
    getStorageSync: () => '',
    setStorageSync: () => {},
  };
  const file = path.resolve(__dirname, '../pages/game/game.js');
  delete require.cache[file];
  require(file);
  return pageDef;
}

function createInstance(def) {
  const inst = Object.assign({}, def);
  inst.data = Object.assign({}, def.data);
  inst.setData = (patch, cb) => {
    Object.assign(inst.data, patch);
    if (typeof cb === 'function') cb();
  };
  return inst;
}

// 固定 3×3 棋盘：空格 (0,2)，正确路径：
// 1(0,0) → 2(0,1) → 3(1,0) → 4(1,1) → 5(0,2 空格) → 6(1,2) → 7(2,2) → 8(2,1) → 9(2,0)
function fixedPuzzle() {
  return {
    rows: 3, cols: 3, k: 1, maxValue: 9,
    grid: [
      [1, 2, 0],
      [3, 4, 6],
      [9, 8, 7],
    ],
    solution: [
      { r: 0, c: 0 }, { r: 0, c: 1 }, { r: 1, c: 0 },
      { r: 1, c: 1 }, { r: 0, c: 2 }, { r: 1, c: 2 },
      { r: 2, c: 2 }, { r: 2, c: 1 }, { r: 2, c: 0 },
    ],
  };
}

function setupPage(levelIndex, mode) {
  const def = loadGamePage();
  const page = createInstance(def);
  page.onLoad({ level: String(levelIndex || 0) });
  if (mode) {
    page.inputMode = mode;
    page._applyMode();
  }
  page.onReady();
  return page;
}

function useFixedPuzzle(page, puzzle) {
  page.puzzle = puzzle;
  page.engine = new Engine(puzzle);
  page.draw();
}

function centerOf(page, p) {
  const g = page._computeGeom();
  return {
    x: g.offX + (p.c + 0.5) * g.cellW,
    y: g.offY + (p.r + 0.5) * g.cellH,
  };
}

test('游戏页：按 solution 触摸拖动能连线并过关', () => {
  const page = setupPage(0, 'drag');
  useFixedPuzzle(page, fixedPuzzle());
  const sol = fixedPuzzle().solution;

  page.onTouchStart({ touches: [centerOf(page, sol[0])] });
  assert.strictEqual(page.engine.status, 'playing');
  assert.strictEqual(page.engine.currentNumber, 1);

  for (let i = 1; i < sol.length; i++) {
    page.onTouchMove({ touches: [centerOf(page, sol[i])] });
  }
  page.onTouchEnd({});
  assert.strictEqual(page.engine.status, 'won');
  assert.strictEqual(page.data.showResult, true);
  assert.strictEqual(page.data.currentNumber, sol.length);
});

test('游戏页：斜向连线不会被角点误判成直行格', () => {
  const page = setupPage(0, 'drag');
  const puzzle = fixedPuzzle();
  useFixedPuzzle(page, puzzle);
  const sol = puzzle.solution;
  page.onTouchStart({ touches: [centerOf(page, sol[0])] });
  for (let i = 1; i <= 3; i++) page.onTouchMove({ touches: [centerOf(page, sol[i])] });
  // 当前在 4(1,1)，直接拖到对角空格 (0,2)
  page.onTouchMove({ touches: [centerOf(page, sol[4])] });
  assert.strictEqual(page.engine.currentNumber, 5);
  assert.strictEqual(page.engine.assigned['0,2'], 5);
});

test('游戏页：随机棋盘的 solution 都能触摸通关（重复 30 次）', () => {
  for (let n = 0; n < 30; n++) {
    const page = setupPage(0, 'drag');
    const sol = page.puzzle.solution;
    page.onTouchStart({ touches: [centerOf(page, sol[0])] });
    for (let i = 1; i < sol.length; i++) {
      page.onTouchMove({ touches: [centerOf(page, sol[i])] });
    }
    page.onTouchEnd({});
    assert.strictEqual(page.engine.status, 'won', 'iteration ' + n);
  }
});

test('游戏页：拖回上一格可以撤销', () => {
  const page = setupPage(0, 'drag');
  useFixedPuzzle(page, fixedPuzzle());
  const sol = fixedPuzzle().solution;
  page.onTouchStart({ touches: [centerOf(page, sol[0])] });
  page.onTouchMove({ touches: [centerOf(page, sol[1])] });
  assert.strictEqual(page.engine.currentNumber, 2);
  page.onTouchMove({ touches: [centerOf(page, sol[0])] });
  assert.strictEqual(page.engine.currentNumber, 1);
});

test('游戏页：未连完松手不判负，可继续连线', () => {
  const page = setupPage(0, 'drag');
  useFixedPuzzle(page, fixedPuzzle());
  const sol = fixedPuzzle().solution;
  page.onTouchStart({ touches: [centerOf(page, sol[0])] });
  page.onTouchMove({ touches: [centerOf(page, sol[1])] });
  page.onTouchEnd({});
  assert.strictEqual(page.engine.status, 'playing');
  assert.strictEqual(page.data.showResult, false);
  assert.strictEqual(page.engine.currentNumber, 2);
  // 松手后继续拖到下一格仍可前进
  page.onTouchStart({ touches: [centerOf(page, sol[1])] });
  page.onTouchMove({ touches: [centerOf(page, sol[2])] });
  assert.strictEqual(page.engine.currentNumber, 3);
});

test('游戏页：从非 1 格子开始不响应', () => {
  const page = setupPage(0, 'drag');
  useFixedPuzzle(page, fixedPuzzle());
  const p = { r: 0, c: 1 };
  page.onTouchStart({ touches: [centerOf(page, p)] });
  assert.strictEqual(page.engine.status, 'idle');
  assert.strictEqual(page.engine.currentNumber, 0);
});

// ---------- 点击模式 ----------

test('游戏页（点击模式）：依次点击 solution 即可过关', () => {
  const page = setupPage(0, 'click');
  useFixedPuzzle(page, fixedPuzzle());
  const sol = fixedPuzzle().solution;
  for (let i = 0; i < sol.length; i++) {
    page.onTouchStart({ touches: [centerOf(page, sol[i])] });
    page.onTouchEnd({ touches: [centerOf(page, sol[i])] });
  }
  assert.strictEqual(page.engine.status, 'won');
  assert.strictEqual(page.data.currentNumber, sol.length);
  assert.strictEqual(page.data.showResult, true);
});

test('游戏页（点击模式）：点错数字不会前进', () => {
  const page = setupPage(0, 'click');
  useFixedPuzzle(page, fixedPuzzle());
  page.onTouchStart({ touches: [centerOf(page, { r: 0, c: 0 })] }); // 点 1 开始
  assert.strictEqual(page.engine.currentNumber, 1);
  page.onTouchStart({ touches: [centerOf(page, { r: 1, c: 0 })] }); // 点 3，不合法
  assert.strictEqual(page.engine.currentNumber, 1);
  page.onTouchStart({ touches: [centerOf(page, { r: 1, c: 1 })] }); // 点 4，不相邻
  assert.strictEqual(page.engine.currentNumber, 1);
});

test('游戏页（点击模式）：点上一格可撤销', () => {
  const page = setupPage(0, 'click');
  useFixedPuzzle(page, fixedPuzzle());
  page.onTouchStart({ touches: [centerOf(page, { r: 0, c: 0 })] });
  page.onTouchStart({ touches: [centerOf(page, { r: 0, c: 1 })] });
  assert.strictEqual(page.engine.currentNumber, 2);
  page.onTouchStart({ touches: [centerOf(page, { r: 0, c: 0 })] });
  assert.strictEqual(page.engine.currentNumber, 1);
});

test('游戏页（点击模式）：走进死路不判负，点上一格可退回继续', () => {
  const page = setupPage(0, 'click');
  // 3×3：正确路径 1(0,0)->2(0,1)->3(0,2)->4(1,2)->5(2,2)->6(2,1)->7(2,0)->8(1,1)->9(1,0 空格)
  // 若从 1 直接点 (1,0) 空格（变成 2），周围无 3 可接 → 死路，但不应直接结束
  const p = {
    rows: 3, cols: 3, k: 1, maxValue: 9,
    grid: [
      [1, 2, 3],
      [0, 8, 4],
      [7, 6, 5],
    ],
    solution: [
      { r: 0, c: 0 }, { r: 0, c: 1 }, { r: 0, c: 2 },
      { r: 1, c: 2 }, { r: 2, c: 2 }, { r: 2, c: 1 },
      { r: 2, c: 0 }, { r: 1, c: 1 }, { r: 1, c: 0 },
    ],
  };
  useFixedPuzzle(page, p);
  page.onTouchStart({ touches: [centerOf(page, { r: 0, c: 0 })] });
  page.onTouchStart({ touches: [centerOf(page, { r: 1, c: 0 })] }); // 空格变 2，死路
  assert.strictEqual(page.engine.status, 'playing');
  assert.strictEqual(page.engine.deadEnd, true);
  assert.strictEqual(page.data.showResult, false);
  // 点上一格（1）退回
  page.onTouchStart({ touches: [centerOf(page, { r: 0, c: 0 })] });
  assert.strictEqual(page.engine.currentNumber, 1);
  assert.strictEqual(page.engine.deadEnd, false);
  // 改走 2 可通关
  const sol = p.solution;
  for (let i = 1; i < sol.length; i++) {
    page.onTouchStart({ touches: [centerOf(page, sol[i])] });
  }
  assert.strictEqual(page.engine.status, 'won');
});

test('游戏页（点击模式）：随机棋盘 solution 连点 30 次通关', () => {
  for (let n = 0; n < 30; n++) {
    const page = setupPage(0, 'click');
    const sol = page.puzzle.solution;
    for (let i = 0; i < sol.length; i++) {
      page.onTouchStart({ touches: [centerOf(page, sol[i])] });
    }
    assert.strictEqual(page.engine.status, 'won', 'iteration ' + n);
  }
});

test('游戏页：切换模式按钮在 click/drag 之间切换', () => {
  const page = setupPage(0, 'click');
  assert.strictEqual(page.data.mode, 'click');
  page.onToggleMode();
  assert.strictEqual(page.data.mode, 'drag');
  assert.strictEqual(page.inputMode, 'drag');
  page.onToggleMode();
  assert.strictEqual(page.data.mode, 'click');
});

test('游戏页：过关后显示过关画面与弹窗，下一关按钮可继续', async () => {
  const page = setupPage(0, 'click');
  page.winDialogDelay = 0;
  // 测试环境没有真实画布，模拟取不到 artCanvas 节点
  page._initArtCanvas = (cb) => cb();
  useFixedPuzzle(page, fixedPuzzle());
  const sol = fixedPuzzle().solution;
  for (let i = 0; i < sol.length; i++) {
    page.onTouchStart({ touches: [centerOf(page, sol[i])] });
  }
  assert.strictEqual(page.engine.status, 'won');
  assert.strictEqual(page.data.showResult, true);
  assert.strictEqual(page.data.showWinArt, true);
  // 等弹窗定时器触发（没有画布时会立即弹出）
  await new Promise((r) => setTimeout(r, 30));
  assert.strictEqual(page.data.showWinDialog, true);

  page.onNext();
  assert.strictEqual(page.data.levelIndex, 1);
  assert.strictEqual(page.data.status, 'idle');
  assert.strictEqual(page.data.showWinDialog, false);
  assert.strictEqual(page.data.showWinArt, false);
});

test('游戏页：即使画布动画不可用，过关弹窗也一定会出现', async () => {
  const page = setupPage(0, 'click');
  page.winDialogDelay = 0;
  // artCanvas 一直没有节点（模拟旧基础库/异常）
  page._initArtCanvas = (cb) => { /* 永不回调 */ };
  useFixedPuzzle(page, fixedPuzzle());
  const sol = fixedPuzzle().solution;
  for (let i = 0; i < sol.length; i++) {
    page.onTouchStart({ touches: [centerOf(page, sol[i])] });
  }
  // 直接调用动画启动（模拟节点找到后 callback 才被调用）
  page._startArtAnimation();
  await new Promise((r) => setTimeout(r, 30));
  assert.strictEqual(page.data.showWinDialog, true);
});

test('游戏页：过关后返回主菜单按钮调用 navigateBack', () => {
  let backed = false;
  const page = setupPage(0, 'click');
  global.wx.navigateBack = () => { backed = true; };
  page.onBackHome();
  assert.strictEqual(backed, true);
});

// ---------- 提示 / 显示答案 ----------

test('游戏页：提示按钮高亮下一步，且跟随当前进度', () => {
  const page = setupPage(0, 'click');
  useFixedPuzzle(page, fixedPuzzle());
  // 初始状态提示数字 1
  page.onHint();
  let hint = page.effects.find((e) => e.type === 'hint');
  assert.ok(hint);
  assert.deepStrictEqual({ r: hint.r, c: hint.c }, { r: 0, c: 0 });

  // 连到 1、2 后提示 3(1,0)
  page.onTouchStart({ touches: [centerOf(page, { r: 0, c: 0 })] });
  page.onTouchStart({ touches: [centerOf(page, { r: 0, c: 1 })] });
  page.onHint();
  hint = page.effects.find((e) => e.type === 'hint');
  assert.ok(hint);
  assert.deepStrictEqual({ r: hint.r, c: hint.c }, { r: 1, c: 0 });
});

test('游戏页：显示答案/隐藏答案切换，显示答案时禁止操作', () => {
  const page = setupPage(0, 'click');
  useFixedPuzzle(page, fixedPuzzle());
  page.onToggleAnswer();
  assert.strictEqual(page.data.showAnswer, true);
  assert.strictEqual(page.showAnswer, true);
  // 显示答案时点击不响应
  page.onTouchStart({ touches: [centerOf(page, { r: 0, c: 0 })] });
  assert.strictEqual(page.engine.currentNumber, 0);
  page.onToggleAnswer();
  assert.strictEqual(page.data.showAnswer, false);
  // 隐藏后可正常操作
  page.onTouchStart({ touches: [centerOf(page, { r: 0, c: 0 })] });
  assert.strictEqual(page.engine.currentNumber, 1);
});

test('游戏页：死路时点提示不会报错，也不产生提示', () => {
  const page = setupPage(0, 'click');
  const p = {
    rows: 3, cols: 3, k: 1, maxValue: 9,
    grid: [
      [1, 2, 3],
      [0, 8, 4],
      [7, 6, 5],
    ],
    solution: [
      { r: 0, c: 0 }, { r: 0, c: 1 }, { r: 0, c: 2 },
      { r: 1, c: 2 }, { r: 2, c: 2 }, { r: 2, c: 1 },
      { r: 2, c: 0 }, { r: 1, c: 1 }, { r: 1, c: 0 },
    ],
  };
  useFixedPuzzle(page, p);
  page.onTouchStart({ touches: [centerOf(page, { r: 0, c: 0 })] });
  page.onTouchStart({ touches: [centerOf(page, { r: 1, c: 0 })] }); // 死路
  assert.strictEqual(page.engine.deadEnd, true);
  page.onHint();
  assert.strictEqual(page.effects.filter((e) => e.type === 'hint').length, 0);
});

// ---------- 时间限制 / 星级 / 体力 ----------

test('游戏页：进入关卡显示倒计时与体力', () => {
  const page = setupPage(0, 'click');
  assert.strictEqual(page.data.timeText, '03:10'); // 第 1 关限时 190 秒
  assert.strictEqual(page.data.stamina, 25);       // 进入关卡消耗 5 点体力
  page._stopTimer();
});

test('游戏页：倒计时结束未过关判失败，可再来一次', () => {
  const page = setupPage(0, 'click');
  useFixedPuzzle(page, fixedPuzzle());
  page.attemptStart = Date.now() - 200000; // 超过第 1 关 190 秒限时
  page._tickTimer();
  assert.strictEqual(page.engine.status, 'lost');
  assert.strictEqual(page.data.status, 'lost');
  assert.strictEqual(page.data.showResult, true);
  assert.strictEqual(page.data.showWinArt, false);
  assert.ok(page.data.failReason.indexOf('时间到') >= 0);
  assert.strictEqual(page.data.timeText, '00:00');
  // 超时后不能撤回继续、也不能继续点击
  page.onUndo();
  assert.strictEqual(page.engine.status, 'lost');
  page.onTouchStart({ touches: [centerOf(page, fixedPuzzle().solution[0])] });
  assert.strictEqual(page.engine.currentNumber, 0);

  // 再来一次：重新扣除体力并重开倒计时
  page.onRetry();
  assert.strictEqual(page.engine.status, 'idle');
  assert.strictEqual(page.data.status, 'idle');
  assert.strictEqual(page.data.showResult, false);
  assert.strictEqual(page.data.stamina, 25);
  assert.strictEqual(page.data.timeText, '03:10');
  page._stopTimer();
});

test('游戏页：过关用时决定星级与返还体力', () => {
  const cases = [
    { elapsed: 0, stars: 3, refund: 5, text: '★★★' },
    { elapsed: 120000, stars: 2, refund: 3, text: '★★☆' }, // 剩余 70/190 ≈ 36.8%
    { elapsed: 170000, stars: 1, refund: 1, text: '★☆☆' }, // 剩余 20/190 ≈ 10.5%
  ];
  cases.forEach((c) => {
    const page = setupPage(0, 'click');
    page.winDialogDelay = 0;
    page._initArtCanvas = (cb) => cb();
    useFixedPuzzle(page, fixedPuzzle());
    page.attemptStart = Date.now() - c.elapsed;
    const sol = fixedPuzzle().solution;
    for (let i = 0; i < sol.length; i++) {
      page.onTouchStart({ touches: [centerOf(page, sol[i])] });
    }
    assert.strictEqual(page.engine.status, 'won');
    assert.strictEqual(page.data.stars, c.stars);
    assert.strictEqual(page.data.starText, c.text);
    assert.ok(page.data.refundText.indexOf('返还 +' + c.refund + ' 体力') >= 0,
      page.data.refundText);
    page._stopTimer();
  });
});

test('游戏页：超过限时后才完成也判超时失败', () => {
  const page = setupPage(0, 'click');
  page.winDialogDelay = 0;
  page._initArtCanvas = (cb) => cb();
  useFixedPuzzle(page, fixedPuzzle());
  page.attemptStart = Date.now() - 200000;
  const sol = fixedPuzzle().solution;
  for (let i = 0; i < sol.length; i++) {
    page.onTouchStart({ touches: [centerOf(page, sol[i])] });
  }
  assert.strictEqual(page.engine.status, 'lost');
  assert.strictEqual(page.data.status, 'lost');
  assert.strictEqual(page.data.showResult, true);
  assert.strictEqual(page.data.showWinArt, false);
});

// ---------- 挑战关卡（记忆模式） ----------

function setupChallengePage(mode) {
  const def = loadGamePage();
  const page = createInstance(def);
  page.onLoad({ challenge: '1' });
  if (mode) {
    page.inputMode = mode;
    page._applyMode();
  }
  page.onReady();
  return page;
}

function createRecordingCtx() {
  const texts = [];
  return {
    texts,
    scale() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
    arc() {}, arcTo() {}, closePath() {}, fill() {}, stroke() {}, save() {},
    restore() {}, setLineDash() {},
    fillText(t) { texts.push(String(t)); },
  };
}

test('挑战关卡：开局展示数字，5 秒后全部隐藏只保留 1 号方块', () => {
  const page = setupChallengePage('click');
  assert.strictEqual(page.data.challenge, true);
  assert.strictEqual(page.data.titleText, '挑战关卡');
  assert.strictEqual(page.data.memoryCountdown, 5);
  assert.strictEqual(page.data.rows, 4);
  assert.strictEqual(page.data.cols, 4);
  assert.strictEqual(page.data.total, 16);

  // 5 秒记忆阶段禁止操作
  const start = page.puzzle.solution[0];
  page.onTouchStart({ touches: [centerOf(page, start)] });
  assert.strictEqual(page.engine.status, 'idle');
  assert.strictEqual(page.engine.currentNumber, 0);

  const ctx = createRecordingCtx();
  page.ctx = ctx;
  page.draw();
  // 显示阶段：12 个数字 + 4 个空格 '?'
  const numsBefore = ctx.texts.filter((t) => /^\d+$/.test(t));
  const qBefore = ctx.texts.filter((t) => t === '?');
  assert.strictEqual(numsBefore.length, 16 - page.data.k);
  assert.strictEqual(qBefore.length, page.data.k);

  // 模拟 5 秒展示时间结束
  page._revealUntil = Date.now() - 1;
  page._tickTimer();
  assert.strictEqual(page._numbersHidden, true);
  assert.strictEqual(page.data.memoryCountdown, 0);

  ctx.texts.length = 0;
  page.draw();
  assert.strictEqual(ctx.texts.length, 16);
  assert.strictEqual(ctx.texts.filter((t) => t === '?').length, 15);
  assert.deepStrictEqual(ctx.texts.filter((t) => /^\d+$/.test(t)), ['1']);
  page._stopTimer();
});

test('挑战关卡：不显示提示/答案，过关不影响主线进度，再来一局重新展示数字', () => {
  const stored = {};
  const page = setupChallengePage('click');
  global.wx.setStorageSync = (key, value) => { stored[key] = value; };
  page.winDialogDelay = 0;
  page._initArtCanvas = (cb) => cb();
  // 提示与显示答案在挑战关卡中禁用
  page.onHint();
  page.onToggleAnswer();
  assert.strictEqual(page.effects.filter((e) => e.type === 'hint').length, 0);
  assert.strictEqual(page.data.showAnswer, false);

  const sol = page.puzzle.solution;
  page._revealUntil = Date.now() - 1;
  page._tickTimer();
  for (let i = 0; i < sol.length; i++) {
    page.onTouchStart({ touches: [centerOf(page, sol[i])] });
  }
  assert.strictEqual(page.engine.status, 'won');
  assert.strictEqual(stored.ctl_current_level, undefined);
  assert.strictEqual(stored.ctl_unlocked_level, undefined);
  assert.ok(stored.ctl_challenge_best);
  assert.ok(stored.ctl_challenge_best.stars >= 1);

  page.onNext();
  assert.strictEqual(page.data.challenge, true);
  assert.strictEqual(page.data.titleText, '挑战关卡');
  assert.strictEqual(page.data.status, 'idle');
  assert.strictEqual(page.data.memoryCountdown, 5);
  page._stopTimer();
});

test('挑战关卡：点错一次立即失败', () => {
  const page = setupChallengePage('click');
  useFixedPuzzle(page, fixedPuzzle());
  page._numbersHidden = true;
  page.onTouchStart({ touches: [centerOf(page, { r: 0, c: 0 })] }); // 1
  assert.strictEqual(page.engine.currentNumber, 1);
  page.onTouchStart({ touches: [centerOf(page, { r: 1, c: 0 })] }); // 点 3，连错
  assert.strictEqual(page.engine.status, 'lost');
  assert.strictEqual(page.data.status, 'lost');
  assert.strictEqual(page.data.showResult, true);
  assert.ok(page.data.failReason.indexOf('连错') >= 0);
  page.onUndo();
  assert.strictEqual(page.engine.status, 'lost');
  page._stopTimer();
});

test('挑战关卡：拖动模式拖到错误格子立即失败', () => {
  const page = setupChallengePage('drag');
  useFixedPuzzle(page, fixedPuzzle());
  page._numbersHidden = true;
  page.onTouchStart({ touches: [centerOf(page, { r: 0, c: 0 })] });
  assert.strictEqual(page.engine.currentNumber, 1);
  page.onTouchMove({ touches: [centerOf(page, { r: 1, c: 0 })] }); // 拖到错误的 3
  assert.strictEqual(page.engine.status, 'lost');
  assert.strictEqual(page.data.status, 'lost');
  assert.strictEqual(page.data.showResult, true);
  assert.ok(page.data.failReason.indexOf('连错') >= 0);
  page._stopTimer();
});

test('挑战关卡：走进死路也算连错立即失败', () => {
  const page = setupChallengePage('click');
  useFixedPuzzle(page, {
    rows: 3, cols: 3, k: 1, maxValue: 9,
    grid: [
      [1, 2, 3],
      [0, 8, 4],
      [7, 6, 5],
    ],
    solution: [
      { r: 0, c: 0 }, { r: 0, c: 1 }, { r: 0, c: 2 },
      { r: 1, c: 2 }, { r: 2, c: 2 }, { r: 2, c: 1 },
      { r: 2, c: 0 }, { r: 1, c: 1 }, { r: 1, c: 0 },
    ],
  });
  page._numbersHidden = true;
  page.onTouchStart({ touches: [centerOf(page, { r: 0, c: 0 })] });
  page.onTouchStart({ touches: [centerOf(page, { r: 1, c: 0 })] }); // 空格变 2 后无路可走
  assert.strictEqual(page.engine.status, 'lost');
  assert.strictEqual(page.data.showResult, true);
  assert.ok(page.data.failReason.indexOf('连错') >= 0);
  page._stopTimer();
});
