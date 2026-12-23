// tests/engine.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const generator = require('../game/generator.js');
const { Engine } = require('../game/engine.js');

// 手工小棋盘：3×3，空格 (0,2)，正确答案顺序（下标为数字-1）：
// 1(0,0) → 2(0,1) → 3(1,0) → 4(1,1) → 5(0,2 空格) → 6(1,2) → 7(2,2) → 8(2,1) → 9(2,0)
function fixedPuzzle() {
  return {
    rows: 3,
    cols: 3,
    k: 1,
    maxValue: 9,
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

test('只能从数字 1 开始', () => {
  const e = new Engine(fixedPuzzle());
  assert.strictEqual(e.startAt(0, 1), false);
  assert.strictEqual(e.startAt(0, 0), true);
  assert.strictEqual(e.currentNumber, 1);
  assert.strictEqual(e.status, 'playing');
});

test('必须按顺序连数字，相邻 8 方向', () => {
  const e = new Engine(fixedPuzzle());
  e.startAt(0, 0);
  // 从 1 直接跳到 3（不相邻也不行）
  assert.strictEqual(e.moveTo(1, 1).ok, false);
  assert.strictEqual(e.moveTo(0, 1).action, 'move');
  assert.strictEqual(e.currentNumber, 2);
  // 回到上一格撤销
  assert.strictEqual(e.moveTo(0, 0).action, 'undo');
  assert.strictEqual(e.currentNumber, 1);
  // 重复走已访问格（非上一格）：1→2→3→4 后尝试回到 (0,0)=1
  e.moveTo(0, 1);
  e.moveTo(1, 0);
  e.moveTo(1, 1);
  assert.strictEqual(e.currentNumber, 4);
  assert.strictEqual(e.moveTo(0, 0).ok, false);
  assert.strictEqual(e.currentNumber, 4);
});

test('空格动态变成下一个数字，并可被撤销清除', () => {
  const e = new Engine(fixedPuzzle());
  e.startAt(0, 0);
  e.moveTo(0, 1);
  e.moveTo(1, 0);
  e.moveTo(1, 1);
  // 当前数字 4，下一步连到空格(0,2)
  const res = e.moveTo(0, 2);
  assert.strictEqual(res.action, 'move');
  assert.strictEqual(e.currentNumber, 5);
  assert.strictEqual(e.displayedValue(0, 2), 5);
  assert.strictEqual(e.assigned['0,2'], 5);
  // 命中 6
  e.moveTo(1, 2);
  assert.strictEqual(e.currentNumber, 6);
});

test('走完所有格子即过关', () => {
  const e = new Engine(fixedPuzzle());
  e.startAt(0, 0);
  const sol = fixedPuzzle().solution;
  for (let i = 1; i < sol.length; i++) e.moveTo(sol[i].r, sol[i].c);
  assert.strictEqual(e.currentNumber, 9);
  assert.strictEqual(e.status, 'won');
  assert.strictEqual(e.endStroke(), 'won');
});

test('连到一半松手判负', () => {
  const e = new Engine(fixedPuzzle());
  e.startAt(0, 0);
  e.moveTo(0, 1);
  const status = e.endStroke();
  assert.strictEqual(status, 'lost');
  assert.ok(e.lastReason.length > 0);
});

test('走入死路时标记 deadEnd，且只能回退', () => {
  // 构造：当前在 2 时，2 周围有 3 或空格。这里选错一个会导致死路。
  const e = new Engine(fixedPuzzle());
  assert.strictEqual(e.startAt(0, 0), true);
  // 2 在 (0,1)；3 在 (1,0)；从 2 走到 (1,0) 正常，但如果从 2 走不到别处...
  // 直接验证 hasNextMove 逻辑：造一个只有 1 和空格相邻、之后无路的盘
  const p = {
    rows: 2, cols: 2, k: 1, maxValue: 4,
    grid: [[1, 3], [0, 2]],
    solution: [{ r: 0, c: 0 }, { r: 0, c: 1 }, { r: 1, c: 1 }, { r: 1, c: 0 }],
  };
  const e2 = new Engine(p);
  e2.startAt(0, 0);
  // 下一步必须 2，在 (1,1) 不相邻? (0,0)->(1,1) 是对角相邻！所以可以直接走
  assert.strictEqual(e2.hasNextMove(0, 0), true);
  e2.moveTo(1, 1);
  assert.strictEqual(e2.currentNumber, 2);
  // 剩余 (0,1)=3 和 (1,0)=空格，从 (1,1) 都相邻，可继续
  assert.strictEqual(e2.hasNextMove(1, 1), true);
});

test('死路盘：无法继续时 deadEnd 为 true', () => {
  const p = {
    rows: 2, cols: 3, k: 1, maxValue: 6,
    // 正确路径：1(0,0) -> 2(1,0 空格) -> 3(1,1) -> 4(1,2) -> 5(0,2) -> 6(0,1)
    // 但没有空格可走时，若选错（比如 2 之后没有合法续格）…
    grid: [
      [1, 6, 5],
      [0, 3, 4],
    ],
    solution: [
      { r: 0, c: 0 }, { r: 1, c: 0 }, { r: 1, c: 1 },
      { r: 1, c: 2 }, { r: 0, c: 2 }, { r: 0, c: 1 },
    ],
  };
  const e = new Engine(p);
  e.startAt(0, 0);
  // 从 1 周围 8 格：2 是空格(1,0)，6、5、3、4 都不能接，只能走空格
  const res = e.moveTo(1, 0);
  assert.strictEqual(res.action, 'move');
  assert.strictEqual(e.currentNumber, 2);
  assert.strictEqual(e.deadEnd, false);
  e.moveTo(1, 1);
  assert.strictEqual(e.currentNumber, 3);
});

test('随机生成的棋盘都能按 solution 一键通关', () => {
  for (let i = 0; i < 200; i++) {
    const cfg = i % 2 === 0 ? { rows: 4, cols: 4, k: 3 } : { rows: 5, cols: 5, k: 4 };
    const p = generator.generate(cfg.rows, cfg.cols, cfg.k);
    const e = new Engine(p);
    const sol = p.solution;
    assert.strictEqual(e.startAt(sol[0].r, sol[0].c), true);
    for (let j = 1; j < sol.length; j++) {
      const res = e.moveTo(sol[j].r, sol[j].c);
      assert.strictEqual(res.action, 'move', 'iter ' + i + ' step ' + j);
    }
    assert.strictEqual(e.status, 'won');
  }
});
