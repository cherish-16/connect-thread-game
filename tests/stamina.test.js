// tests/stamina.test.js
// 体力、星级、返还与关卡时间限制难度曲线测试。
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const storage = require('../utils/storage.js');
const scoring = require('../game/scoring.js');
const LEVEL_CONFIGS = require('../config/levels.js');

const MIN = 60 * 1000;
const REGEN = storage.STAMINA_REGEN_MS;
const T0 = new Date(2026, 11, 22, 10, 0, 0).getTime();

test('体力：初始为 30 点，每次消耗 5 点', () => {
  storage._resetMemory();
  assert.strictEqual(storage.getStamina(T0).value, 30);
  const r1 = storage.spendStamina(5, T0);
  assert.deepStrictEqual({ ok: r1.ok, value: r1.value }, { ok: true, value: 25 });
  const r2 = storage.spendStamina(5, T0);
  assert.strictEqual(r2.value, 20);
});

test('体力：每 6 分钟恢复 1 点，不足 6 分钟不恢复', () => {
  storage._resetMemory();
  storage.spendStamina(5, T0); // 30 -> 25，从 T0 开始计时
  assert.strictEqual(storage.getStamina(T0 + REGEN - 1).value, 25);
  assert.strictEqual(storage.getStamina(T0 + REGEN).value, 26);
  assert.strictEqual(storage.getStamina(T0 + REGEN * 2 + 500).value, 27);
  // 恢复后重新计时：距上次恢复不足 6 分钟不再增加
  assert.strictEqual(storage.getStamina(T0 + REGEN * 2 + REGEN - 1).value, 27);
  // 时间足够久时恢复封顶 30
  assert.strictEqual(storage.getStamina(T0 + REGEN * 100).value, 30);
});

test('体力：消耗时不足 5 点则失败且不扣减', () => {
  storage._resetMemory();
  for (let i = 0; i < 6; i++) {
    assert.strictEqual(storage.spendStamina(5, T0).ok, true);
  }
  assert.strictEqual(storage.getStamina(T0).value, 0);
  const r = storage.spendStamina(5, T0);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.value, 0);
  assert.strictEqual(storage.getStamina(T0).value, 0);
});

test('体力：返还不会超过上限 30', () => {
  storage._resetMemory();
  storage.spendStamina(5, T0); // 25
  assert.strictEqual(storage.addStamina(1, T0).value, 26);
  assert.strictEqual(storage.addStamina(3, T0).value, 29);
  assert.strictEqual(storage.addStamina(5, T0).value, 30);
  assert.strictEqual(storage.addStamina(10, T0).value, 30);
});

test('体力：距离下一点恢复的倒计时', () => {
  storage._resetMemory();
  assert.strictEqual(storage.getRegenRemainMs(T0), 0);
  storage.spendStamina(5, T0);
  assert.strictEqual(storage.getRegenRemainMs(T0), REGEN);
  assert.strictEqual(storage.getRegenRemainMs(T0 + 2 * MIN), REGEN - 2 * MIN);
  assert.strictEqual(storage.getRegenRemainMs(T0 + REGEN), REGEN); // 恢复 1 点后重新开始 6 分钟计时
});

test('体力：跨天重置为 30 点', () => {
  storage._resetMemory();
  const lateDay1 = new Date(2026, 11, 22, 23, 50, 0).getTime();
  const day2 = new Date(2026, 11, 23, 0, 5, 0).getTime();
  storage.spendStamina(15, lateDay1); // 15
  storage.spendStamina(5, lateDay1);  // 10
  assert.strictEqual(storage.getStamina(lateDay1).value, 10);
  assert.strictEqual(storage.getStamina(day2).value, 30);
  // 重置后可以正常再次消耗
  assert.strictEqual(storage.spendStamina(5, day2).value, 25);
});

test('星级：按剩余时间比例评定 3/2/1 星，超时为 0 星', () => {
  assert.strictEqual(scoring.computeStars(0, 10000), 3);
  assert.strictEqual(scoring.computeStars(5000, 10000), 3);
  assert.strictEqual(scoring.computeStars(5001, 10000), 2);
  assert.strictEqual(scoring.computeStars(7500, 10000), 2);
  assert.strictEqual(scoring.computeStars(7501, 10000), 1);
  assert.strictEqual(scoring.computeStars(10000, 10000), 1);
  assert.strictEqual(scoring.computeStars(10001, 10000), 0);
  assert.strictEqual(scoring.computeStars(1, 0), 0);
});

test('星级：体力返还规则 3 星 5 点 / 2 星 3 点 / 1 星 1 点', () => {
  assert.strictEqual(scoring.staminaRefund(3), 5);
  assert.strictEqual(scoring.staminaRefund(2), 3);
  assert.strictEqual(scoring.staminaRefund(1), 1);
  assert.strictEqual(scoring.staminaRefund(0), 0);
  assert.strictEqual(scoring.starsToText(3), '★★★');
  assert.strictEqual(scoring.starsToText(2), '★★☆');
  assert.strictEqual(scoring.starsToText(1), '★☆☆');
  assert.strictEqual(scoring.starsToText(0), '☆☆☆');
});

test('关卡星级：只保留历史最好成绩', () => {
  storage._resetMemory();
  assert.strictEqual(storage.getStars(0), 0);
  assert.strictEqual(storage.setStars(0, 2), 2);
  assert.strictEqual(storage.setStars(0, 1), 2);
  assert.strictEqual(storage.getStars(0), 2);
  assert.strictEqual(storage.setStars(0, 3), 3);
  assert.strictEqual(storage.getStars(0), 3);
  assert.strictEqual(storage.getStars(1), 0);
});

test('挑战关卡最佳成绩：保留更高星级或同星级更快用时', () => {
  storage._resetMemory();
  assert.deepStrictEqual(storage.getChallengeBest(), { stars: 0, elapsedMs: 0 });
  assert.deepStrictEqual(storage.setChallengeBest({ stars: 2, elapsedMs: 60000 }), { stars: 2, elapsedMs: 60000 });
  // 同星级但更慢：不覆盖
  assert.deepStrictEqual(storage.setChallengeBest({ stars: 2, elapsedMs: 70000 }), { stars: 2, elapsedMs: 60000 });
  // 同星级更快：覆盖
  assert.deepStrictEqual(storage.setChallengeBest({ stars: 2, elapsedMs: 50000 }), { stars: 2, elapsedMs: 50000 });
  // 更高星级：覆盖
  assert.deepStrictEqual(storage.setChallengeBest({ stars: 3, elapsedMs: 80000 }), { stars: 3, elapsedMs: 80000 });
  // 更低星级：不覆盖
  assert.deepStrictEqual(storage.setChallengeBest({ stars: 1, elapsedMs: 10000 }), { stars: 3, elapsedMs: 80000 });
  assert.deepStrictEqual(storage.getChallengeBest(), { stars: 3, elapsedMs: 80000 });
});

test('关卡配置：每关都有正数时间限制，且难度逐关递增', () => {
  let prevCells = 0;
  let prevK = -1;
  let prevPerCell = Infinity;
  LEVEL_CONFIGS.forEach((cfg, i) => {
    assert.ok(Number.isFinite(cfg.timeLimit) && cfg.timeLimit > 0, 'level ' + (i + 1) + ' timeLimit');
    assert.strictEqual(cfg.timeLimit, Math.floor(cfg.timeLimit), 'level ' + (i + 1) + ' timeLimit integer');
    assert.ok(cfg.timeLimit >= 180, 'level ' + (i + 1) + ' timeLimit should be at least 3 minutes');
    const cells = cfg.rows * cfg.cols;
    const perCell = cfg.timeLimit / cells;
    if (i > 0) {
      // 棋盘变大，或同棋盘空格增多
      assert.ok(cells > prevCells || (cells === prevCells && cfg.k > prevK),
        'level ' + (i + 1) + ' should be harder by board/empties');
      // 时间也计入难度：每格平均可用时间严格递减
      assert.ok(perCell < prevPerCell - 1e-9,
        'level ' + (i + 1) + ' time per cell should decrease: ' + perCell + ' vs ' + prevPerCell);
      // 同棋盘下时间限制本身严格收紧
      if (cells === prevCells) {
        assert.ok(cfg.timeLimit < LEVEL_CONFIGS[i - 1].timeLimit,
          'level ' + (i + 1) + ' timeLimit should decrease within same board');
      }
    }
    assert.ok(perCell >= 0.8, 'level ' + (i + 1) + ' time per cell too tight: ' + perCell);
    prevCells = cells;
    prevK = cfg.k;
    prevPerCell = perCell;
  });
});
