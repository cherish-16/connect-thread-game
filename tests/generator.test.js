// tests/generator.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const generator = require('../game/generator.js');
const LEVEL_CONFIGS = require('../config/levels.js');

test('generate: 每个关卡配置都能生成合法棋盘（各 50 次随机）', () => {
  LEVEL_CONFIGS.forEach((cfg, idx) => {
    for (let i = 0; i < 50; i++) {
      const p = generator.generate(cfg.rows, cfg.cols, cfg.k);
      assert.strictEqual(p.rows, cfg.rows, 'level ' + idx + ' rows');
      assert.strictEqual(p.cols, cfg.cols, 'level ' + idx + ' cols');
      assert.strictEqual(p.maxValue, cfg.rows * cfg.cols, 'level ' + idx + ' maxValue');
      const err = generator.validate(p);
      assert.strictEqual(err, null, 'level ' + (idx + 1) + ' iter ' + i + ': ' + err);
      // 空格数量
      let zeros = 0;
      for (let r = 0; r < p.rows; r++) {
        for (let c = 0; c < p.cols; c++) if (p.grid[r][c] === 0) zeros++;
      }
      assert.strictEqual(zeros, cfg.k, 'level ' + idx + ' empty count');
    }
  });
});

test('generate: 相同种子结果确定', () => {
  const a = generator.generate(4, 4, 3, { seed: 12345 });
  const b = generator.generate(4, 4, 3, { seed: 12345 });
  assert.deepStrictEqual(a.grid, b.grid);
  assert.deepStrictEqual(a.solution, b.solution);
});

test('validate: 能识别非法棋盘', () => {
  assert.ok(generator.validate({ rows: 3, cols: 3, k: 1, solution: [{ r: 0, c: 0 }], grid: [[1, 0, 0], [0, 0, 0], [0, 0, 0]] }));
  const p = generator.generate(3, 3, 1, { seed: 1 });
  const bad = JSON.parse(JSON.stringify(p));
  bad.grid[bad.solution[0].r][bad.solution[0].c] = 2;
  assert.ok(generator.validate(bad));
});

test('generate: 大棋盘生成耗时合理', () => {
  const cfg = LEVEL_CONFIGS[LEVEL_CONFIGS.length - 1];
  const start = Date.now();
  for (let i = 0; i < 5; i++) {
    const p = generator.generate(cfg.rows, cfg.cols, cfg.k);
    assert.strictEqual(generator.validate(p), null);
  }
  const avg = (Date.now() - start) / 5;
  assert.ok(avg < 300, 'avg generate time ' + avg + 'ms');
});
