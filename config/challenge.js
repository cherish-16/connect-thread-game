// config/challenge.js
// 挑战关卡（记忆模式）配置：开局只展示数字 5 秒，随后全部隐藏，仅保留 1 号方块。
'use strict';

module.exports = {
  rows: 4,
  cols: 4,
  k: 4,
  timeLimit: 180,   // 秒，与普通关卡一样不低于 3 分钟
  revealMs: 5000,   // 开局展示数字的时长（毫秒）
};
