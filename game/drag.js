// game/drag.js
// 拖动模式的落点解析：避免斜向拖动时手指擦到旁边的格子导致误连。
//
// 思路：
// - 指针落在正交相邻格（上下左右）时，先看它是否明显偏向斜角（垂直偏移 >= diagQ 格）；
//   如果是，且对应的斜角格是合法下一步，就优先连斜角格（即使手指此刻在侧边格内）。
// - 指针落在侧边格靠近边界的位置（偏移大、离侧边格中心远）且斜角不可走时，先不落子，
//   等手指继续移动：要么滑进斜角格，要么深入侧边格中心区域再连侧边格。
// - 指针在正交点附近（垂直偏移很小）时照常连正交格，不影响正常横竖拖动。
'use strict';

const DEFAULT_DIAG_Q = 0.3;   // 垂直偏移达到 0.3 格即认为“斜向意图”
const DEFAULT_ORTHO_D = 0.35;  // 距正交格中心的距离小于此值才确认正交移动

function isLegalNext(engine, r, c) {
  if (r < 0 || r >= engine.rows || c < 0 || c >= engine.cols) return false;
  if (engine.isVisited(r, c)) return false;
  const expected = engine.path.length + 1;
  const v = engine.grid[r][c];
  return v === 0 || v === expected;
}

// fc, fr：指针在网格中的连续坐标（以格为单位，列向右、行向下）。
// 返回应尝试连接的格子 { r, c }；null 表示“悬而未决”（暂不落子）。
function resolveDragCell(engine, fc, fr, opts) {
  if (!engine) return null;
  const o = opts || {};
  const diagQ = o.diagQ != null ? o.diagQ : DEFAULT_DIAG_Q;
  const orthoD = o.orthoD != null ? o.orthoD : DEFAULT_ORTHO_D;

  const c = Math.floor(fc);
  const r = Math.floor(fr);
  if (r < 0 || r >= engine.rows || c < 0 || c >= engine.cols) return null;

  const path = engine.path || [];
  if (engine.status !== 'playing' || !path.length) return { r, c };
  const last = path[path.length - 1];
  const dr = r - last.r;
  const dc = c - last.c;
  const ortho = (Math.abs(dr) === 1 && dc === 0) || (dr === 0 && Math.abs(dc) === 1);
  // 斜角、同格、非相邻格：交给原有拖拽采样逻辑处理
  if (!ortho) return { r, c };

  // 指针相对上一格中心的偏移（格为单位）
  const px = fc - (last.c + 0.5);
  const py = fr - (last.r + 0.5);
  // 垂直运动方向的偏移量：横向移动看 y 偏移，纵向移动看 x 偏移
  const q = dc !== 0 ? py : px;
  const perp = q >= 0 ? 1 : -1;

  // 距正交格中心的距离
  const cdx = fc - (c + 0.5);
  const cdy = fr - (r + 0.5);
  const dist = Math.sqrt(cdx * cdx + cdy * cdy);

  if (Math.abs(q) >= diagQ) {
    const diag = dc !== 0
      ? { r: last.r + perp, c: c }
      : { r: r, c: last.c + perp };
    if (isLegalNext(engine, diag.r, diag.c)) return diag;
    // 斜角不可走：手指还在侧边格靠边区域时先不落子，深入中心后再确认正交格
    if (dist > orthoD) return null;
  }
  return { r, c };
}

module.exports = {
  resolveDragCell,
  DEFAULT_DIAG_Q,
  DEFAULT_ORTHO_D,
};
