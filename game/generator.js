// game/generator.js
// 棋盘随机生成器：基于“蛇形哈密顿路径 + 回溯重连（backbite）随机化”。
// 生成结果保证：存在一条覆盖全部格子的一笔路径 1 → R*C；
// 路径上除首尾（必为 1 和 M）外随机挑 K 个位置设为空格，空格隐藏其本应出现的数字。
'use strict';

function createRng(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rand) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

const DIRS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1],
];

function inBounds(r, c, rows, cols) {
  return r >= 0 && r < rows && c >= 0 && c < cols;
}

// 蛇形（牛耕式）路径：对任意 R×C 都存在，作为随机化的起点。
function buildSnakePath(rows, cols) {
  const path = [];
  for (let r = 0; r < rows; r++) {
    if (r % 2 === 0) {
      for (let c = 0; c < cols; c++) path.push({ r, c });
    } else {
      for (let c = cols - 1; c >= 0; c--) path.push({ r, c });
    }
  }
  return path;
}

// 一次 backbite 变换：从路径末端出发，任选一个相邻格作为新的连接点，
// 把后面的那段路径翻转，仍是合法哈密顿路径。
function backbiteOnce(path, rows, cols, rand) {
  const n = path.length;
  if (n < 3) return;
  const end = path[n - 1];
  const pred = path[n - 2];
  const candidates = [];
  for (let d = 0; d < DIRS.length; d++) {
    const nr = end.r + DIRS[d][0];
    const nc = end.c + DIRS[d][1];
    if (!inBounds(nr, nc, rows, cols)) continue;
    if (nr === pred.r && nc === pred.c) continue;
    candidates.push({ r: nr, c: nc });
  }
  if (!candidates.length) return;
  const pick = candidates[Math.floor(rand() * candidates.length)];
  let k = -1;
  for (let i = 0; i < n; i++) {
    if (path[i].r === pick.r && path[i].c === pick.c) {
      k = i;
      break;
    }
  }
  if (k < 0 || k >= n - 1) return;
  const tail = path.splice(k + 1);
  tail.reverse();
  for (let i = 0; i < tail.length; i++) path.push(tail[i]);
}

// 生成一关棋盘。
// 返回 { rows, cols, k, maxValue, grid, solution }
// grid[r][c]: 预填数字；0 表示空格。
// solution: 正确路径 [{r,c}, ...]，第 i 个元素的数字为 i+1（空格动态填充）。
function generate(rows, cols, k, options) {
  const opts = options || {};
  const total = rows * cols;
  if (k < 0 || k > total - 2) {
    throw new Error('invalid empty count: ' + k);
  }
  const rand = opts.rng || createRng(
    opts.seed != null ? opts.seed : ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0)
  );

  const path = buildSnakePath(rows, cols);
  if (rand() < 0.5) path.reverse();
  const steps = Math.max(100, total * total);
  for (let i = 0; i < steps; i++) {
    if (rand() < 0.5) path.reverse();
    backbiteOnce(path, rows, cols, rand);
  }

  // 空格只能放在路径下标 1 .. total-2（首格必为 1，末格必为最大值 M）
  const candidates = [];
  for (let i = 1; i <= total - 2; i++) candidates.push(i);
  shuffle(candidates, rand);
  const emptySet = {};
  for (let i = 0; i < k; i++) emptySet[candidates[i]] = true;

  const grid = [];
  for (let r = 0; r < rows; r++) {
    const row = new Array(cols);
    for (let c = 0; c < cols; c++) row[c] = 0;
    grid.push(row);
  }
  const solution = [];
  for (let i = 0; i < total; i++) {
    const p = path[i];
    solution.push({ r: p.r, c: p.c });
    grid[p.r][p.c] = emptySet[i] ? 0 : i + 1;
  }

  return { rows, cols, k, maxValue: total, grid, solution };
}

// 校验器：返回 null 表示合法，否则返回错误原因（测试与调试用）。
function validate(puzzle) {
  const rows = puzzle.rows;
  const cols = puzzle.cols;
  const k = puzzle.k;
  const solution = puzzle.solution;
  const grid = puzzle.grid;
  if (!solution || solution.length !== rows * cols) return 'solution length mismatch';
  const seen = {};
  let zeros = 0;
  for (let i = 0; i < solution.length; i++) {
    const p = solution[i];
    if (!inBounds(p.r, p.c, rows, cols)) return 'out of bounds at ' + i;
    const key = p.r + ',' + p.c;
    if (seen[key]) return 'duplicate cell ' + key;
    seen[key] = true;
    if (grid[p.r][p.c] === 0) zeros++;
  }
  if (zeros !== k) return 'empty count mismatch';
  for (let i = 0; i < solution.length; i++) {
    const p = solution[i];
    if (i > 0) {
      const q = solution[i - 1];
      const d = Math.max(Math.abs(p.r - q.r), Math.abs(p.c - q.c));
      if (d !== 1) return 'not adjacent at ' + i;
    }
    const v = grid[p.r][p.c];
    if (v !== 0 && v !== i + 1) return 'value mismatch at ' + i;
  }
  if (grid[solution[0].r][solution[0].c] !== 1) return 'no start cell 1';
  return null;
}

module.exports = {
  generate,
  validate,
  createRng,
  buildSnakePath,
};
