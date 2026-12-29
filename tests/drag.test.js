// tests/drag.test.js
// 拖动落点解析（防斜向误触）的单元测试与页面集成测试。
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { Engine } = require('../game/engine.js');
const { resolveDragCell } = require('../game/drag.js');

// 3×3：正确路径 1(0,0)->2(0,1)->3(0,2)->4(1,2)->5(2,2)->6(2,1)->7(2,0)->8(1,1)->9(1,0 空格)
function puzzle() {
  return {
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
}

// 已从 1 连到 7（停在 (2,0)）
function engineAtSeven() {
  const p = puzzle();
  const e = new Engine(p);
  e.startAt(0, 0);
  const sol = p.solution;
  for (let i = 1; i <= 6; i++) e.moveTo(sol[i].r, sol[i].c);
  assert.strictEqual(e.currentNumber, 7);
  assert.deepStrictEqual(e.path[e.path.length - 1], { r: 2, c: 0 });
  return e;
}

test('drag: 从 7 斜向拖向 8 时，手指擦到上方空格靠边区域优先连斜角的 8', () => {
  const e = engineAtSeven();
  // 指针在 (1,0) 空格（正交格）靠右的区域：fc=0.85, fr=1.85
  const cell = resolveDragCell(e, 0.85, 1.85);
  assert.deepStrictEqual(cell, { r: 1, c: 1 });
});

test('drag: 手指在正交格中心附近时仍按正交格处理', () => {
  const e = engineAtSeven();
  assert.deepStrictEqual(resolveDragCell(e, 0.5, 1.5), { r: 1, c: 0 });
  // 轻微偏移（< 0.3 格）不触发斜角优先
  assert.deepStrictEqual(resolveDragCell(e, 0.62, 1.9), { r: 1, c: 0 });
});

test('drag: 斜角格不可走且手指还在正交格边缘时先不落子，深入中心后再确认', () => {
  const e = new Engine(puzzle());
  e.startAt(0, 0);
  e.moveTo(0, 1); // 2
  e.moveTo(0, 2); // 3
  e.moveTo(1, 2); // 4，停在 (1,2)，下一步 5 在 (2,2)
  // 指针在 (1,1) 靠下区域（垂直向下移动，看 x 偏移？不，此时从 (1,2) 向左移动看 y 偏移）
  // (1,1) 中心 (1.5,1.5)，指针 (1.5,1.93) → 向下偏移 0.43，指向斜角 (2,1)=6 不可走（期望 5），
  // 且距正交格中心 0.43 > 0.35（靠边区域）：先不落子，等手指继续移动
  assert.strictEqual(resolveDragCell(e, 1.5, 1.93), null);
  // 靠近正交格中心（dist 0.25）则确认斜角不可走后连正交格
  assert.deepStrictEqual(resolveDragCell(e, 1.5, 1.75), { r: 1, c: 1 });
  // 指针移到 (1,1) 中心附近后，确认正交格 (1,1)
  assert.deepStrictEqual(resolveDragCell(e, 1.5, 1.5), { r: 1, c: 1 });
});

test('drag: 非播放状态或非相邻格原样返回格子', () => {
  const e = new Engine(puzzle());
  assert.deepStrictEqual(resolveDragCell(e, 0.5, 0.5), { r: 0, c: 0 });
  assert.strictEqual(resolveDragCell(e, -0.5, 0.5), null);
});

// 集成：用能复用的页面测试驱动（模拟小程序 Page/wx 环境）
function loadGamePage() {
  let pageDef = null;
  global.Page = (def) => { pageDef = def; };
  global.wx = {
    createSelectorQuery() {
      const self = { in() { return self; }, select() { return self; }, fields() { return self; }, boundingClientRect() { return self; } };
      const ctx = {
        scale() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
        arc() {}, arcTo() {}, closePath() {}, fill() {}, stroke() {}, save() {},
        restore() {}, setLineDash() {}, fillText() {},
      };
      self.exec = (cb) => cb([
        { node: { getContext: () => ctx, width: 0, height: 0 }, width: 600, height: 600 },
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
  const inst = Object.assign({}, pageDef);
  inst.data = Object.assign({}, pageDef.data);
  inst.setData = (patch, cb) => {
    Object.assign(inst.data, patch);
    if (typeof cb === 'function') cb();
  };
  inst.onLoad({ level: '0' });
  inst.inputMode = 'drag';
  inst._applyMode();
  inst.onReady();
  return inst;
}

function pointIn(page, fc, fr) {
  const g = page._computeGeom();
  return { x: g.offX + fc * g.cellW, y: g.offY + fr * g.cellH };
}

test('游戏页：拖动时斜向擦到旁边空格不会误连，而是连到斜角的正确格子', () => {
  const page = loadGamePage();
  page.puzzle = puzzle();
  page.engine = new Engine(page.puzzle);
  const sol = page.puzzle.solution;
  const center = (p) => pointIn(page, p.c + 0.5, p.r + 0.5);
  page.onTouchStart({ touches: [center(sol[0])] });
  for (let i = 1; i <= 6; i++) page.onTouchMove({ touches: [center(sol[i])] });
  assert.strictEqual(page.engine.currentNumber, 7);
  // 斜向拖向 8(1,1)，手指先进入上方空格 (1,0) 靠右边缘
  page.onTouchMove({ touches: [pointIn(page, 0.85, 1.85)] });
  assert.strictEqual(page.engine.currentNumber, 8);
  assert.deepStrictEqual(page.engine.path[page.engine.path.length - 1], { r: 1, c: 1 });
  // 继续拖到 9(1,0) 中心完成
  page.onTouchMove({ touches: [center(sol[8])] });
  assert.strictEqual(page.engine.status, 'won');
  page._stopTimer();
});
