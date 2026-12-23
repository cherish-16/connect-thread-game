// tests/solver.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const generator = require('../game/generator.js');
const { Engine } = require('../game/engine.js');
const { findNextHint } = require('../game/solver.js');
const LEVEL_CONFIGS = require('../config/levels.js');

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

test('solver: 初始状态提示数字 1 的位置', () => {
  const e = new Engine(fixedPuzzle());
  assert.deepStrictEqual(findNextHint(e), { r: 0, c: 0 });
});

test('solver: 沿标准解逐步前进时提示下一格', () => {
  const p = fixedPuzzle();
  const e = new Engine(p);
  e.startAt(p.solution[0].r, p.solution[0].c);
  for (let i = 1; i < p.solution.length; i++) {
    const hint = findNextHint(e);
    assert.deepStrictEqual(hint, p.solution[i], 'step ' + i);
    e.moveTo(hint.r, hint.c);
  }
  assert.strictEqual(e.status, 'won');
  assert.strictEqual(findNextHint(e), null);
});

test('solver: 走错进入死路时返回 null', () => {
  // 3×3：1(0,0)->2(0,1)->3(0,2)->4(1,2)->5(2,2)->6(2,1)->7(2,0)->8(1,1)->9(1,0 空格)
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
  const e = new Engine(p);
  e.startAt(0, 0);
  e.moveTo(1, 0); // 空格变 2，死路
  assert.strictEqual(e.deadEnd, true);
  assert.strictEqual(findNextHint(e), null);
});

test('solver: 走偏进入死路后提示返回 null，重置后按提示可正常通关', () => {
  // 2×3：标准解 1(0,0)->2(0,1)->3(0,2)->4(1,2)->5(1,1)->6(1,0 空格)
  const p = {
    rows: 2, cols: 3, k: 1, maxValue: 6,
    grid: [
      [1, 2, 3],
      [0, 5, 4],
    ],
    solution: [
      { r: 0, c: 0 }, { r: 0, c: 1 }, { r: 0, c: 2 },
      { r: 1, c: 2 }, { r: 1, c: 1 }, { r: 1, c: 0 },
    ],
  };
  const e = new Engine(p);
  e.startAt(0, 0);
  e.moveTo(1, 0); // 空格变 2，死路
  assert.strictEqual(e.deadEnd, true);
  assert.strictEqual(findNextHint(e), null);
  // 重置后按提示可通关
  e.startAt(0, 0);
  let steps = 1;
  while (e.status === 'playing') {
    const h = findNextHint(e);
    assert.ok(h);
    e.moveTo(h.r, h.c);
    steps++;
    assert.ok(steps <= 6);
  }
  assert.strictEqual(e.status, 'won');
});

test('solver: 随机生成的棋盘从头按提示走一定能通关（覆盖各关卡配置）', () => {
  for (let idx = 0; idx < LEVEL_CONFIGS.length; idx += 3) {
    const cfg = LEVEL_CONFIGS[idx];
    const p = generator.generate(cfg.rows, cfg.cols, cfg.k);
    const e = new Engine(p);
    e.startAt(findNextHint(e).r, findNextHint(e).c);
    let steps = 0;
    while (e.status === 'playing') {
      const h = findNextHint(e);
      assert.ok(h, 'level ' + idx + ' step ' + steps);
      const res = e.moveTo(h.r, h.c);
      assert.strictEqual(res.action, 'move');
      steps++;
      assert.ok(steps <= p.rows * p.cols);
    }
    assert.strictEqual(e.status, 'won');
  }
});
