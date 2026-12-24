// game/artwork.js
// 过关后展示的程序化风景画 + 烟花动画（纯 Canvas 绘制，不依赖图片资源）。
'use strict';

function seeded(seed) {
  let s = (seed >>> 0) || 1;
  return function () {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const THEMES = [
  {
    // 0 暮色山峦
    sky: ['#1b1747', '#6b3a8b', '#ff9a6b'],
    sun: '#fff0b3',
    glow: 'rgba(255, 180, 110, 0.55)',
    sunX: 0.68,
    sunY: 0.4,
    sunR: 0.1,
    ridges: ['#543f92', '#38296e', '#231a4a'],
    water: true,
    stars: 70,
    aurora: false,
    blossoms: false,
  },
  {
    // 1 极光夜空
    sky: ['#041324', '#0c3352', '#17728a'],
    sun: '#eaf6ff',
    glow: 'rgba(120, 220, 255, 0.35)',
    sunX: 0.22,
    sunY: 0.24,
    sunR: 0.07,
    ridges: ['#15546e', '#0e3d55', '#092a3e'],
    water: true,
    stars: 110,
    aurora: true,
    blossoms: false,
  },
  {
    // 2 晨曦湖泊
    sky: ['#2f6fb2', '#8fc3e8', '#ffe1b8'],
    sun: '#fff6d8',
    glow: 'rgba(255, 225, 160, 0.6)',
    sunX: 0.5,
    sunY: 0.42,
    sunR: 0.11,
    ridges: ['#7aa59a', '#4f8073', '#33615a'],
    water: true,
    stars: 0,
    aurora: false,
    blossoms: true,
  },
  {
    // 3 花海晚霞
    sky: ['#3b2a6d', '#b44b8b', '#ffb6a3'],
    sun: '#fff0d0',
    glow: 'rgba(255, 170, 170, 0.5)',
    sunX: 0.3,
    sunY: 0.36,
    sunR: 0.09,
    ridges: ['#8f4c8c', '#6d3570', '#45244d'],
    water: false,
    stars: 45,
    aurora: false,
    blossoms: true,
  },
];

function ridgePoints(w, n, baseY, amp, rand) {
  const pts = [];
  let prev = rand();
  for (let i = 0; i <= n; i++) {
    const r = prev * 0.45 + rand() * 0.55;
    prev = r;
    const taper = Math.sin((Math.PI * i) / n);
    pts.push({ x: (w * i) / n, y: baseY - amp * r * (0.55 + 0.45 * taper) });
  }
  return pts;
}

function fillRidge(ctx, pts, w, h, color) {
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    const mx = (pts[i - 1].x + pts[i].x) / 2;
    const my = (pts[i - 1].y + pts[i].y) / 2;
    ctx.quadraticCurveTo(pts[i - 1].x, pts[i - 1].y, mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function drawPicture(ctx, w, h, levelIndex) {
  const idx = (((levelIndex | 0) % THEMES.length) + THEMES.length) % THEMES.length;
  const th = THEMES[idx];
  const rand = seeded((levelIndex + 1) * 7919 + 101);

  // 天空
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, th.sky[0]);
  sky.addColorStop(0.55, th.sky[1]);
  sky.addColorStop(1, th.sky[2]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // 星星
  for (let i = 0; i < th.stars; i++) {
    const sx = rand() * w;
    const sy = rand() * h * 0.55;
    const sr = 0.5 + rand() * 1.6;
    ctx.globalAlpha = 0.25 + rand() * 0.7;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 极光
  if (th.aurora) {
    const colors = ['rgba(110, 255, 200, 0.32)', 'rgba(120, 190, 255, 0.3)', 'rgba(190, 130, 255, 0.26)'];
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      const baseY = h * (0.16 + k * 0.07);
      ctx.moveTo(0, baseY);
      for (let x = 0; x <= w; x += w / 24) {
        const y = baseY + Math.sin((x / w) * Math.PI * (2.6 + k) + k * 1.7) * h * 0.05;
        ctx.lineTo(x, y);
      }
      ctx.lineWidth = h * (0.07 - k * 0.012);
      ctx.strokeStyle = colors[k];
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  }

  // 太阳/月亮光晕
  const sunX = w * th.sunX;
  const sunY = h * th.sunY;
  const sunR = w * th.sunR;
  const glow = ctx.createRadialGradient(sunX, sunY, sunR * 0.3, sunX, sunY, sunR * 4);
  glow.addColorStop(0, th.glow);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunR * 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = th.sun;
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
  ctx.fill();

  // 飞鸟
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    const bx = w * (0.15 + rand() * 0.6);
    const by = h * (0.12 + rand() * 0.18);
    const s = 4 + rand() * 5;
    ctx.beginPath();
    ctx.moveTo(bx - s, by);
    ctx.quadraticCurveTo(bx - s * 0.4, by - s * 0.7, bx, by);
    ctx.quadraticCurveTo(bx + s * 0.4, by - s * 0.7, bx + s, by);
    ctx.stroke();
  }

  // 远山 / 近山
  const waterH = th.water ? h * 0.2 : 0;
  const ground = h - waterH;
  const bases = [ground - h * 0.12, ground - h * 0.04, ground + h * 0.02];
  const amps = [h * 0.16, h * 0.13, h * 0.1];
  for (let k = 0; k < 3; k++) {
    const pts = ridgePoints(w, 9, bases[k], amps[k], rand);
    fillRidge(ctx, pts, w, h, th.ridges[k]);
  }

  // 花丛点缀
  if (th.blossoms) {
    for (let i = 0; i < 26; i++) {
      const fx = rand() * w;
      const fy = ground - rand() * h * 0.06;
      const fr = 1.5 + rand() * 2.5;
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = idx === 3 ? '#ffd1dc' : '#ffc9e0';
      ctx.beginPath();
      ctx.arc(fx, fy, fr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // 湖面
  if (th.water) {
    const wg = ctx.createLinearGradient(0, ground - 10, 0, h);
    wg.addColorStop(0, th.ridges[2]);
    wg.addColorStop(1, th.sky[0]);
    ctx.fillStyle = wg;
    ctx.fillRect(0, ground - 10, w, h - ground + 10);
    for (let i = 0; i < 16; i++) {
      const ly = ground + (i + 1) * (waterH / 18);
      const lw = w * (0.15 + rand() * 0.5);
      const lx = sunX - lw / 2 + (rand() - 0.5) * w * 0.12;
      ctx.globalAlpha = 0.25 * (1 - i / 18);
      ctx.strokeStyle = th.sun;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + lw, ly);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // 四周轻微暗角
  const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(8, 10, 24, 0.35)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
}

function createFireworks(w, h) {
  const particles = [];
  let nextBurst = 0;
  let now = 0;
  const palette = ['#ffd166', '#ff6b6b', '#4ecdc4', '#a78bfa', '#f472b6', '#ffffff', '#7dd3fc'];

  function burst(t) {
    const cx = w * (0.15 + Math.random() * 0.7);
    const cy = h * (0.12 + Math.random() * 0.45);
    const color = palette[Math.floor(Math.random() * palette.length)];
    const n = 24 + Math.floor(Math.random() * 16);
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n + Math.random() * 0.25;
      const sp = w * (0.08 + Math.random() * 0.16);
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        born: t,
        life: 800 + Math.random() * 600,
        color,
        size: 1.5 + Math.random() * 2.5,
      });
    }
  }

  return {
    update(t) {
      now = t;
      let guard = 0;
      while (nextBurst <= t && guard < 10) {
        burst(nextBurst);
        nextBurst += 550 + Math.random() * 500;
        guard++;
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        if (t - particles[i].born > particles[i].life) particles.splice(i, 1);
      }
    },
    draw(ctx) {
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const age = (now - p.born) / 1000;
        const alpha = Math.max(0, 1 - (now - p.born) / p.life);
        const x = p.x + p.vx * age;
        const y = p.y + p.vy * age + 120 * age * age;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(0.5, p.size * alpha), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  };
}

// 第 step 步（从 1 开始）连上后的颜色：与棋盘上格子一致（彩虹渐变、柔和浅色）
function stepColor(step, total) {
  const t = total > 1 ? (step - 1) / (total - 1) : 0;
  const hue = Math.round(8 + t * 300) % 360;
  return 'hsl(' + hue + ', 68%, 66%)';
}

// 用连线后的格子颜色拼成一幅马赛克风景画。
// grid: 二维数组，value 为每格上的数字（1..total）；空格使用动态填充的数字。
// 返回是否成功绘制（无有效网格时返回 false，调用方可用 drawPicture 兜底）。
function drawGridPicture(ctx, w, h, grid, levelIndex) {
  if (!grid || !grid.length || !grid[0] || !grid[0].length) return false;
  const rows = grid.length;
  const cols = grid[0].length;
  const total = rows * cols;
  const idx = (((levelIndex | 0) % THEMES.length) + THEMES.length) % THEMES.length;
  const th = THEMES[idx];
  const rand = seeded((levelIndex + 1) * 7919 + 101);

  // 第一层：马赛克拼图。每格颜色即它连线后变成的颜色，按风景左右对称排列，
  // 再叠加柔光/暗角，让整幅“由格子拼成”的画面有风景画的层次感。
  const cellW = w / cols;
  const cellH = h / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // 左右镜像，使色带在画面中形成对称的“山峦/湖面”轮廓
      const mc = c < cols / 2 ? c : cols - 1 - c;
      const step = Math.max(1, Math.min(total, parseInt(grid[r][mc], 10) || 0));
      const x = c * cellW;
      const y = r * cellH;
      // 边缘留极细分隔线，让“拼图/方块”感更明确
      const gap = Math.max(1, Math.min(cellW, cellH) * 0.04);
      ctx.fillStyle = stepColor(step, total);
      ctx.fillRect(x + gap / 2, y + gap / 2, cellW - gap, cellH - gap);

      // 高光与阴影：上方偏亮、下方偏暗，模拟受光
      const light = (r / Math.max(1, rows - 1));
      ctx.fillStyle = 'rgba(255,255,255,' + (0.28 * (1 - light)).toFixed(3) + ')';
      ctx.fillRect(x + gap / 2, y + gap / 2, cellW - gap, cellH * 0.32);
      ctx.fillStyle = 'rgba(40,30,20,' + (0.18 * light).toFixed(3) + ')';
      ctx.fillRect(x + gap / 2, y + cellH * 0.68, cellW - gap, cellH * 0.32 - gap / 2);
    }
  }

  // 第二层：风景元素（太阳、飞鸟、花丛、水波），以半透明叠在马赛克上
  const sunR = Math.min(w, h) * 0.1;
  const sunX = w * (0.2 + rand() * 0.6);
  const sunY = h * (0.14 + rand() * 0.12);
  try {
    const glow = ctx.createRadialGradient(sunX, sunY, sunR * 0.3, sunX, sunY, sunR * 3.2);
    glow.addColorStop(0, 'rgba(255, 248, 220, 0.75)');
    glow.addColorStop(1, 'rgba(255, 248, 220, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 3.2, 0, Math.PI * 2);
    ctx.fill();
  } catch (e) {}
  ctx.fillStyle = 'rgba(255, 250, 230, 0.9)';
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const bx = w * (0.12 + rand() * 0.76);
    const by = h * (0.16 + rand() * 0.22);
    const s = Math.min(w, h) * (0.02 + rand() * 0.015);
    ctx.beginPath();
    ctx.moveTo(bx - s, by);
    ctx.quadraticCurveTo(bx - s * 0.4, by - s * 0.7, bx, by);
    ctx.quadraticCurveTo(bx + s * 0.4, by - s * 0.7, bx + s, by);
    ctx.stroke();
  }

  for (let i = 0; i < 22; i++) {
    const fx = rand() * w;
    const fy = h * (0.72 + rand() * 0.26);
    const fr = Math.max(2, Math.min(w, h) * (0.008 + rand() * 0.012));
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = idx === 3 ? '#fff0f4' : '#ffffff';
    ctx.beginPath();
    ctx.arc(fx, fy, fr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 第三层：柔和暗角
  try {
    const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.38, w / 2, h / 2, Math.max(w, h) * 0.75);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(40, 30, 40, 0.28)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
  } catch (e) {}
  return true;
}

module.exports = {
  drawPicture,
  drawGridPicture,
  stepColor,
  createFireworks,
  THEMES,
};
