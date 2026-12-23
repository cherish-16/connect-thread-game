// config/levels.js
// 每关的固定棋盘配置：rows 行数、cols 列数、k 空格数、timeLimit 时间限制（秒）。
// 难度随关卡递增：
//   1) 棋盘面积不减；同棋盘下空格数逐关增多（空格占格子比例从约 33% 升到约 66%，
//      空格越多，可选分支越多、越容易走死）；
//   2) 时间限制计入难度：每关限时均不少于 3 分钟（180 秒），且每格平均可用时间
//      timeLimit / (rows * cols) 逐关严格递减（约 21.1 秒 → 5 秒）；
//   3) 终章扩大到 8×8（64 格）。
'use strict';

const LEVEL_CONFIGS = [
  // 入门：3×3（9 格，空格 33% → 56%，限时 3:10 → 3:00，每格 21.1s → 20.0s）
  { rows: 3, cols: 3, k: 3, timeLimit: 190 },
  { rows: 3, cols: 3, k: 4, timeLimit: 185 },
  { rows: 3, cols: 3, k: 5, timeLimit: 180 },
  // 4×4（16 格，空格 31% → 44%，限时 5:12 → 4:56，每格 19.5s → 18.5s）
  { rows: 4, cols: 4, k: 5, timeLimit: 312 },
  { rows: 4, cols: 4, k: 6, timeLimit: 304 },
  { rows: 4, cols: 4, k: 7, timeLimit: 296 },
  // 4×5（20 格，空格 35% → 45%，限时 6:00 → 5:40，每格 18.0s → 17.0s）
  { rows: 4, cols: 5, k: 7, timeLimit: 360 },
  { rows: 4, cols: 5, k: 8, timeLimit: 350 },
  { rows: 4, cols: 5, k: 9, timeLimit: 340 },
  // 5×5（25 格，空格 40% → 48%，限时 6:40 → 6:15，每格 16.0s → 15.0s）
  { rows: 5, cols: 5, k: 10, timeLimit: 400 },
  { rows: 5, cols: 5, k: 11, timeLimit: 385 },
  { rows: 5, cols: 5, k: 12, timeLimit: 375 },
  // 5×6（30 格，空格 43% → 50%，限时 7:00 → 6:30，每格 14.0s → 13.0s）
  { rows: 5, cols: 6, k: 13, timeLimit: 420 },
  { rows: 5, cols: 6, k: 14, timeLimit: 405 },
  { rows: 5, cols: 6, k: 15, timeLimit: 390 },
  // 6×6（36 格，空格 47% → 56%，限时 7:12 → 6:36，每格 12.0s → 11.0s）
  { rows: 6, cols: 6, k: 17, timeLimit: 432 },
  { rows: 6, cols: 6, k: 19, timeLimit: 414 },
  { rows: 6, cols: 6, k: 20, timeLimit: 396 },
  // 6×7（42 格，空格 50% → 60%，限时 7:21 → 6:39，每格 10.5s → 9.5s）
  { rows: 6, cols: 7, k: 21, timeLimit: 441 },
  { rows: 6, cols: 7, k: 23, timeLimit: 420 },
  { rows: 6, cols: 7, k: 25, timeLimit: 399 },
  // 7×7（49 格，空格 53% → 61%，限时 7:21 → 6:32，每格 9.0s → 8.0s）
  { rows: 7, cols: 7, k: 26, timeLimit: 441 },
  { rows: 7, cols: 7, k: 28, timeLimit: 417 },
  { rows: 7, cols: 7, k: 30, timeLimit: 392 },
  // 7×8（56 格，空格 55% → 63%，限时 7:00 → 6:04，每格 7.5s → 6.5s）
  { rows: 7, cols: 8, k: 31, timeLimit: 420 },
  { rows: 7, cols: 8, k: 33, timeLimit: 392 },
  { rows: 7, cols: 8, k: 35, timeLimit: 364 },
  // 8×8 终章（64 格，空格 59% → 66%，限时 6:24 → 5:20，每格 6.0s → 5.0s）
  { rows: 8, cols: 8, k: 38, timeLimit: 384 },
  { rows: 8, cols: 8, k: 40, timeLimit: 352 },
  { rows: 8, cols: 8, k: 42, timeLimit: 320 },
];

module.exports = LEVEL_CONFIGS;
