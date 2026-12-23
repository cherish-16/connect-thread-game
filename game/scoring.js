// game/scoring.js
// 星级评定与体力返还规则。
// 在时间限制内过关：剩余时间 >= 50% → 3 星；>= 25% → 2 星；否则 1 星。
// 返还体力：3 星返还全部消耗（5 点），2 星返还 3 点，1 星返还 1 点。
'use strict';

const STAMINA_COST = 5;
const STAR_3_REMAIN_RATIO = 0.5;
const STAR_2_REMAIN_RATIO = 0.25;

function computeStars(elapsedMs, timeLimitMs) {
  if (!(timeLimitMs > 0)) return 0;
  if (elapsedMs < 0) elapsedMs = 0;
  if (elapsedMs > timeLimitMs) return 0;
  const remainRatio = 1 - elapsedMs / timeLimitMs;
  if (remainRatio >= STAR_3_REMAIN_RATIO) return 3;
  if (remainRatio >= STAR_2_REMAIN_RATIO) return 2;
  return 1;
}

function staminaRefund(stars) {
  if (stars >= 3) return STAMINA_COST;
  if (stars === 2) return 3;
  if (stars === 1) return 1;
  return 0;
}

function starsToText(stars) {
  const s = Math.max(0, Math.min(3, stars | 0));
  return '★★★☆☆☆'.slice(3 - s, 6 - s);
}

module.exports = {
  STAMINA_COST,
  computeStars,
  staminaRefund,
  starsToText,
};
