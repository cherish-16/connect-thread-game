// tests/minigame.test.js
// 用模拟 Canvas 验证小游戏主程序：首页、选关页、游戏流程与过关弹窗按钮。
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const storage = require('../utils/storage.js');
const { MiniGameApp } = require('../minigame/main.js');

function createMockCtx() {
  const noop = () => {};
  return {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
    globalAlpha: 1, shadowColor: '', shadowBlur: 0, shadowOffsetY: 0,
    lineJoin: '', lineCap: '',
    scale: noop, clearRect: noop, fillRect: noop, fillText: noop,
    beginPath: noop, moveTo: noop, lineTo: noop, arc: noop, arcTo: noop, closePath: noop,
    quadraticCurveTo: noop, bezierCurveTo: noop,
    fill: noop, stroke: noop, save: noop, restore: noop, setLineDash: noop,
    rect: noop, clip: noop,
    measureText: (s) => ({ width: String(s).length * 12 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
  };
}

function createMockCanvas() {
  const ctx = createMockCtx();
  return {
    width: 0,
    height: 0,
    getContext: () => ctx,
  };
}

function setupApp() {
  storage._resetMemory();
  const canvas = createMockCanvas();
  const app = new MiniGameApp({
    canvas,
    windowInfo: {
      windowWidth: 375,
      windowHeight: 667,
      pixelRatio: 2,
      statusBarHeight: 20,
      safeArea: { top: 20, bottom: 667 },
    },
    noInput: true,
  });
  app.tick();
  return app;
}

function tap(app, x, y) {
  app.onTouchStart(x, y);
  app.onTouchEnd(x, y);
}

function tapRect(app, rect) {
  tap(app, rect.x + rect.w / 2, rect.y + rect.h / 2);
}

test('小游戏：首页渲染并可进入关卡，完成一关后弹窗按钮可用', () => {
  const app = setupApp();
  assert.strictEqual(app.scene, 'home');
  assert.ok(app.homeButtons.continue);
  assert.ok(app.homeButtons.challenge);
  assert.ok(app.homeButtons.levels);

  // 点“开始游戏”进入第 1 关
  tapRect(app, app.homeButtons.continue);
  assert.strictEqual(app.scene, 'game');
  const play = app.play;
  assert.ok(play.engine);
  assert.strictEqual(play.challengeMode, false);
  app.tick();

  // 按标准解依次点击（默认点击模式）
  const sol = play.puzzle.solution;
  for (let i = 0; i < sol.length; i++) {
    const c = play._cellCenter(sol[i].r, sol[i].c);
    tap(app, c.x, c.y);
  }
  assert.strictEqual(play.engine.status, 'won');
  assert.strictEqual(play.winStars, 3);
  assert.strictEqual(play.winRefund, 5);
  assert.strictEqual(storage.getUnlockedLevel(), 1);

  // 过关动画结束前没有弹窗按钮，结束后出现
  app.tick();
  assert.strictEqual(play.showWinDialog, false);
  play.winDialogAt = Date.now() - 1;
  app.tick();
  assert.strictEqual(play.showWinDialog, true);
  assert.ok(play.hit.winNext);
  assert.ok(play.hit.winHome);

  // 点“返回主菜单”回到首页
  tapRect(app, play.hit.winHome);
  assert.strictEqual(app.scene, 'home');
});

test('小游戏：选关页展示全部 30 关，锁定关卡不可进入', () => {
  const app = setupApp();
  app.tick();
  tapRect(app, app.homeButtons.levels);
  assert.strictEqual(app.scene, 'levels');
  app.tick();
  assert.strictEqual(app.levelsData.length, 30);
  assert.strictEqual(app.levelsData[0].unlocked, true);
  assert.strictEqual(app.levelsData[1].unlocked, false);
  assert.ok(app.levelCards.length > 0);

  // 点击未解锁的第 2 关：不跳转
  const locked = app.levelCards.find((c) => c.index === 1);
  assert.ok(locked);
  tapRect(app, locked);
  assert.strictEqual(app.scene, 'levels');

  // 点击第 1 关进入游戏
  const first = app.levelCards.find((c) => c.index === 0);
  tapRect(app, first);
  assert.strictEqual(app.scene, 'game');
  assert.strictEqual(app.play.titleText, '第 1 关');
});

test('小游戏：挑战关卡 5 秒后隐藏数字，连错立即失败', () => {
  const app = setupApp();
  tapRect(app, app.homeButtons.challenge);
  assert.strictEqual(app.scene, 'game');
  const play = app.play;
  assert.strictEqual(play.challengeMode, true);
  assert.strictEqual(play.titleText, '挑战关卡');
  app.tick();
  assert.strictEqual(play.numbersHidden, false);
  // 记忆阶段点击棋盘无效
  const start = play.puzzle.solution[0];
  const sc = play._cellCenter(start.r, start.c);
  tap(app, sc.x, sc.y);
  assert.strictEqual(play.engine.status, 'idle');

  // 模拟 5 秒结束
  play.revealUntil = Date.now() - 1;
  app.tick();
  assert.strictEqual(play.numbersHidden, true);

  // 开始后点错一次即失败
  tap(app, sc.x, sc.y);
  assert.strictEqual(play.engine.status, 'playing');
  const sol = play.puzzle.solution;
  // 找第一个相邻但并非正确下一步的数字格
  let wrong = null;
  const cur = sol[0];
  for (let r = 0; r < play.puzzle.rows && !wrong; r++) {
    for (let c = 0; c < play.puzzle.cols && !wrong; c++) {
      if (r === cur.r && c === cur.c) continue;
      if (Math.max(Math.abs(r - cur.r), Math.abs(c - cur.c)) !== 1) continue;
      if (r === sol[1].r && c === sol[1].c) continue;
      const v = play.engine.grid[r][c];
      if (v !== 0 && v !== 2) wrong = { r, c };
    }
  }
  assert.ok(wrong, 'should find a wrong neighbor');
  const wc = play._cellCenter(wrong.r, wrong.c);
  tap(app, wc.x, wc.y);
  assert.strictEqual(play.engine.status, 'lost');
  assert.ok(play.failReason.indexOf('连错') >= 0);
  app.tick();
  assert.ok(play.hit.retry);
  assert.ok(play.hit.failHome);
});
