// game/solver.js
// 提示求解：根据当前连线状态，找出下一步应该连接的格子。
'use strict';

const { NEIGHBORS } = require('./engine.js');

// 返回下一步格子的坐标 { r, c }；找不到（已无解/已通关）返回 null。
function findNextHint(engine, maxNodes) {
  if (!engine) return null;
  if (engine.status === 'won' || engine.status === 'lost') return null;
  const path = engine.path || [];
  if (engine.status === 'idle' || path.length === 0) {
    return engine.startCell ? { r: engine.startCell.r, c: engine.startCell.c } : null;
  }
  const total = engine.total;
  if (path.length >= total) return null;

  // 若当前路径仍是标准解的前缀，直接给出标准解的下一格（最快）
  const sol = engine.solution;
  if (sol && sol.length === total && path.length < sol.length) {
    let isPrefix = true;
    for (let i = 0; i < path.length; i++) {
      if (path[i].r !== sol[i].r || path[i].c !== sol[i].c) {
        isPrefix = false;
        break;
      }
    }
    if (isPrefix) return { r: sol[path.length].r, c: sol[path.length].c };
  }

  // 否则在当前位置上做 DFS 搜索一条能连完的后续路径
  const rows = engine.rows;
  const cols = engine.cols;
  const grid = engine.grid;
  const visited = new Set();
  for (let i = 0; i < path.length; i++) visited.add(path[i].r * cols + path[i].c);
  const last = path[path.length - 1];
  const continuation = [];
  const limit = maxNodes || 300000;
  let nodes = 0;

  function dfs(r, c, expected) {
    if (expected > total) return true;
    if (++nodes > limit) return false;
    for (let d = 0; d < NEIGHBORS.length; d++) {
      const nr = r + NEIGHBORS[d][0];
      const nc = c + NEIGHBORS[d][1];
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      const id = nr * cols + nc;
      if (visited.has(id)) continue;
      const v = grid[nr][nc];
      if (v !== 0 && v !== expected) continue;
      visited.add(id);
      continuation.push({ r: nr, c: nc });
      if (dfs(nr, nc, expected + 1)) return true;
      continuation.pop();
      visited.delete(id);
      if (nodes > limit) return false;
    }
    return false;
  }

  if (dfs(last.r, last.c, path.length + 1)) {
    return continuation.length ? continuation[0] : null;
  }
  return null;
}

module.exports = { findNextHint };
