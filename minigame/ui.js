// minigame/ui.js
// 小游戏 Canvas 2D 通用绘制与工具函数。
'use strict';

const FONT_FAMILY = '-apple-system, "PingFang SC", "Helvetica Neue", sans-serif';

function font(size, weight) {
  return (weight ? weight + ' ' : '') + Math.round(size) + 'px ' + FONT_FAMILY;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fillRoundRect(ctx, x, y, w, h, r, color) {
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = color;
  ctx.fill();
}

function strokeRoundRect(ctx, x, y, w, h, r, color, lineWidth) {
  roundRect(ctx, x, y, w, h, r);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth || 1;
  ctx.stroke();
}

function fillGradient(ctx, x, y, w, h, r, c1, c2) {
  roundRect(ctx, x, y, w, h, r);
  try {
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, c1);
    g.addColorStop(1, c2);
    ctx.fillStyle = g;
  } catch (e) {
    ctx.fillStyle = c1;
  }
  ctx.fill();
}

function text(ctx, str, x, y, opts) {
  const o = opts || {};
  ctx.font = font(o.size || 22, o.weight || '');
  ctx.fillStyle = o.color || '#e8ecf8';
  ctx.textAlign = o.align || 'center';
  ctx.textBaseline = o.baseline || 'middle';
  if (o.maxWidth) ctx.fillText(String(str), x, y, o.maxWidth);
  else ctx.fillText(String(str), x, y);
}

function measure(ctx, str, size, weight) {
  ctx.font = font(size, weight || '');
  try {
    const m = ctx.measureText(String(str));
    if (m && typeof m.width === 'number') return m.width;
  } catch (e) {}
  return String(str).length * size * 0.62;
}

function hit(rect, x, y) {
  return !!rect && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

// 中文按字换行，返回行数组
function wrapLines(ctx, str, maxWidth, size, weight) {
  const lines = [];
  const paragraphs = String(str || '').split('\n');
  for (let p = 0; p < paragraphs.length; p++) {
    const para = paragraphs[p];
    if (!para) { lines.push(''); continue; }
    let line = '';
    for (let i = 0; i < para.length; i++) {
      const ch = para[i];
      const test = line + ch;
      if (line && measure(ctx, test, size, weight) > maxWidth) {
        lines.push(line);
        line = ch;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function drawWrapped(ctx, str, x, y, maxWidth, lineHeight, opts) {
  const o = opts || {};
  const size = o.size || 24;
  const lines = wrapLines(ctx, str, maxWidth, size, o.weight || '');
  const align = o.align || 'left';
  for (let i = 0; i < lines.length; i++) {
    text(ctx, lines[i], x, y + i * lineHeight, {
      size,
      weight: o.weight,
      color: o.color,
      align,
    });
  }
  return lines.length * lineHeight;
}

// 毫秒 → mm:ss（向上取整到秒）
function formatClock(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
}

module.exports = {
  font,
  roundRect,
  fillRoundRect,
  strokeRoundRect,
  fillGradient,
  text,
  measure,
  hit,
  wrapLines,
  drawWrapped,
  formatClock,
};
