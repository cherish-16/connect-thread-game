// minigame/play.js
// 小游戏游戏场景：把原小程序游戏页的逻辑与 Canvas 绘制迁移到单画布上。
'use strict';

const LEVEL_CONFIGS = require('../config/levels.js');
const CHALLENGE_CONFIG = require('../config/challenge.js');
const generator = require('../game/generator.js');
const { Engine } = require('../game/engine.js');
const { findNextHint } = require('../game/solver.js');
const artwork = require('../game/artwork.js');
const scoring = require('../game/scoring.js');
const storage = require('../utils/storage.js');
const sound = require('../utils/sound.js');
const ui = require('./ui.js');

const COLOR = {
  bg: '#1b2440',
  boardBg: '#1f2944',
  cellWhite: '#ffffff',
  cellWhiteStroke: '#dfe6f5',
  cellText: '#2b3654',
  emptyStroke: '#b9c4dd',
  emptyMark: '#c3cbe0',
  startRing: '#ffb347',
  dead: '#ff8a7a',
  trail: 'rgba(255, 255, 255, 0.72)',
  glow: 'rgba(255, 255, 255, 0.35)',
};

const POP_MS = 260;
const RIPPLE_MS = 380;
const HINT_MS = 2800;
const WIN_ART_DELAY = 1600;

function effectDuration(e) {
  if (e.type === 'pop') return POP_MS;
  if (e.type === 'hint') return HINT_MS;
  return RIPPLE_MS;
}

function stepColor(step, total) {
  const t = total > 1 ? (step - 1) / (total - 1) : 0;
  const hue = Math.round(8 + t * 300) % 360;
  return 'hsl(' + hue + ', 74%, 58%)';
}

class PlayScene {
  constructor(app) {
    this.app = app;
    this.ctx = app.ctx;
    this.W = app.W;
    this.H = app.H;
    this.safeTop = app.safeTop;
    this.safeBottom = app.safeBottom;
    this.u = app.u;

    this.engine = null;
    this.puzzle = null;
    this.config = null;
    this.levelIndex = 0;
    this.challengeMode = false;
    this.titleText = '第 1 关';
    this.isLastLevel = false;

    this.effects = [];
    this.showAnswer = false;
    this.inputMode = storage.getMode();
    this.hit = {};
    this.layout = null;
    this._dragMistake = false;

    this.attemptStart = 0;
    this.timeLimitMs = 0;
    this.revealUntil = 0;
    this.numbersHidden = false;

    this.showWinArt = false;
    this.showWinDialog = false;
    this.winArtAt = 0;
    this.winDialogAt = 0;
    this.winStars = 0;
    this.winRefund = 0;
    this.winElapsedMs = 0;
    this.winStarText = '';
    this.winRefundText = '';
    this.winTheme = 0;
    this._fireworks = null;
    this.failReason = '';
  }

  enter(levelIndex, challengeMode) {
    this.challengeMode = !!challengeMode;
    this.loadLevel(levelIndex);
  }

  loadLevel(levelIndex) {
    const isChallenge = !!this.challengeMode;
    const index = isChallenge
      ? 0
      : Math.max(0, Math.min(levelIndex, LEVEL_CONFIGS.length - 1));
    const cfg = isChallenge ? CHALLENGE_CONFIG : LEVEL_CONFIGS[index];
    const spend = storage.spendStamina(scoring.STAMINA_COST);
    if (!spend.ok) {
      this.app.showModal('体力不足', '每次挑战需要 5 点体力。每 6 分钟恢复 1 点，每天重置为 30 点。', () => {
        this.app.goHome();
      });
      return false;
    }
    const puzzle = generator.generate(cfg.rows, cfg.cols, cfg.k);
    this.levelIndex = index;
    this.config = cfg;
    this.puzzle = puzzle;
    this.engine = new Engine(puzzle);
    if (this.app.invalidateStamina) this.app.invalidateStamina();
    this.effects = [];
    this.showAnswer = false;
    this.titleText = isChallenge ? '挑战关卡' : '第 ' + (index + 1) + ' 关';
    this.isLastLevel = !isChallenge && index >= LEVEL_CONFIGS.length - 1;
    if (!isChallenge) storage.setCurrentLevel(index);
    this._startAttempt();
    return true;
  }

  _startAttempt() {
    const now = Date.now();
    this.attemptStart = now;
    this.timeLimitMs = (this.config && this.config.timeLimit ? this.config.timeLimit : 60) * 1000;
    this.revealUntil = this.challengeMode ? now + (CHALLENGE_CONFIG.revealMs || 5000) : 0;
    this.numbersHidden = false;
    this.showWinArt = false;
    this.showWinDialog = false;
    this.winArtAt = 0;
    this.winDialogAt = 0;
    this.winStars = 0;
    this.winRefund = 0;
    this._fireworks = null;
    this.failReason = '';
    this._dragMistake = false;
  }

  // ---------- 布局 ----------
  _layout() {
    const u = this.u;
    const W = this.W;
    const H = this.H;
    const margin = u(32);
    const hud = { x: margin, y: this.safeTop + u(12), w: W - margin * 2, h: u(84) };
    const topY = hud.y + hud.h + u(14);
    const hintH = u(52);
    const toolbarH = this.challengeMode ? 0 : u(88);
    const bottomPad = this.safeBottom + u(18);
    const boardTop = topY + u(88);
    const availH = H - bottomPad - hintH - toolbarH - u(10) - boardTop;
    const side = Math.max(u(220), Math.min(W - margin * 2, availH));
    const board = { x: (W - side) / 2, y: boardTop, w: side, h: side };
    const hint = { x: margin, y: board.y + board.h + u(8), w: W - margin * 2, h: hintH };
    const toolbar = { x: 0, y: hint.y + hint.h + u(10), w: W, h: u(76) };
    this.layout = { hud, topY, margin, board, hint, toolbar };
    return this.layout;
  }

  _computeGeom(board) {
    const W = board.w;
    const H = board.h;
    const rows = this.puzzle ? this.puzzle.rows : 1;
    const cols = this.puzzle ? this.puzzle.cols : 1;
    const pad = this.u(10);
    const cell = Math.max(0, Math.min((W - pad * 2) / cols, (H - pad * 2) / rows));
    const gridW = cell * cols;
    const gridH = cell * rows;
    return {
      cell,
      offX: board.x + (W - gridW) / 2,
      offY: board.y + (H - gridH) / 2,
      rows,
      cols,
    };
  }

  _cellCenter(r, c) {
    const board = this._layout().board;
    const g = this._computeGeom(board);
    return {
      x: g.offX + (c + 0.5) * g.cell,
      y: g.offY + (r + 0.5) * g.cell,
    };
  }

  _pointToCell(x, y) {
    if (!this.puzzle) return null;
    const board = this._layout().board;
    if (x < board.x || x > board.x + board.w || y < board.y || y > board.y + board.h) return null;
    const g = this._computeGeom(board);
    if (!(g.cell > 0)) return null;
    const c = Math.floor((x - g.offX) / g.cell);
    const r = Math.floor((y - g.offY) / g.cell);
    if (r < 0 || r >= g.rows || c < 0 || c >= g.cols) return null;
    return { r, c };
  }

  // ---------- 每帧更新 ----------
  update(now) {
    const eng = this.engine;
    if (!eng) return;
    if (this.challengeMode && !this.numbersHidden && now >= this.revealUntil) {
      this.numbersHidden = true;
    }
    if (eng.status !== 'won' && eng.status !== 'lost') {
      if (this.attemptStart && now - this.attemptStart >= this.timeLimitMs) {
        this._onTimeout();
      }
    }
    if (this.effects && this.effects.length) {
      this.effects = this.effects.filter((e) => now - e.start < effectDuration(e));
    }
  }

  _addConnectEffects(r, c) {
    const now = Date.now();
    this.effects.push({ type: 'pop', r, c, start: now });
    this.effects.push({ type: 'ripple', r, c, start: now });
  }

  _clearHint() {
    if (!this.effects) return;
    this.effects = this.effects.filter((e) => e.type !== 'hint');
  }

  // ---------- 渲染 ----------
  draw(now) {
    const ctx = this.ctx;
    if (!ctx || !this.engine) return;
    ctx.fillStyle = COLOR.bg;
    ctx.fillRect(0, 0, this.W, this.H);

    if (this.engine.status === 'won' && this.showWinArt) {
      this._drawWinOverlay(ctx, now);
      return;
    }

    const layout = this._layout();
    this._drawHud(ctx, layout, now);
    this._drawTopbar(ctx, layout);
    this._drawBoard(ctx, layout, now);
    this._drawHint(ctx, layout, now);
    if (!this.challengeMode) this._drawToolbar(ctx, layout);

    if (this.engine.status === 'lost') {
      this._drawLoseOverlay(ctx);
    }
  }

  _drawHud(ctx, layout, now) {
    const u = this.u;
    const hud = layout.hud;
    ui.fillRoundRect(ctx, hud.x, hud.y, hud.w, hud.h, u(18), '#1a2238');

    // 返回按钮
    const back = { x: hud.x + u(14), y: hud.y + u(14), w: u(118), h: hud.h - u(28) };
    ui.fillRoundRect(ctx, back.x, back.y, back.w, back.h, u(14), '#28324f');
    ui.text(ctx, '‹ 返回', back.x + back.w / 2, back.y + back.h / 2, {
      size: u(26), weight: '600', color: '#e8ecf8',
    });
    this.hit.back = back;

    const left = Math.max(0, this.attemptStart + this.timeLimitMs - now);
    const warn = left <= 10000;
    ui.text(ctx, '剩余 ' + ui.formatClock(left), hud.x + hud.w / 2, hud.y + hud.h / 2, {
      size: u(28), weight: '700', color: warn ? '#ff8a7a' : '#7dd3fc',
    });

    const stamina = this.app.getStaminaState ? this.app.getStaminaState(now).value : storage.getStamina(now).value;
    ui.text(ctx, '体力 ' + stamina + ' / ' + storage.MAX_STAMINA, hud.x + hud.w - u(22), hud.y + hud.h / 2, {
      size: u(26), color: '#ffd166', align: 'right',
    });
  }

  _drawTopbar(ctx, layout) {
    const u = this.u;
    const eng = this.engine;
    const W = this.W;
    const margin = layout.margin;
    const by = layout.topY + u(4);
    const bw = u(108);
    const bh = u(60);
    const gap = u(12);

    let bx = W - margin - bw;
    const place = (key, label, color) => {
      const rect = { x: bx, y: by, w: bw, h: bh };
      ui.fillRoundRect(ctx, rect.x, rect.y, rect.w, rect.h, u(18), '#28324f');
      ui.text(ctx, label, rect.x + bw / 2, rect.y + bh / 2, { size: u(26), color: color });
      this.hit[key] = rect;
      bx -= bw + gap;
    };
    place('reset', '重置', '#e8ecf8');
    place('mode', this.inputMode === 'click' ? '点击' : '拖动', '#ffb347');
    if (eng.currentNumber > 1) place('undo', '撤销', '#ffb347');
    if (eng.currentNumber <= 1) this.hit.undo = null;

    const infoMax = Math.max(u(100), bx + gap - margin - u(8));
    ui.text(ctx, this.titleText, margin, layout.topY + u(20), {
      size: u(36), weight: '700', color: '#e8ecf8', align: 'left', maxWidth: infoMax,
    });
    ui.text(ctx, this.puzzle.rows + '×' + this.puzzle.cols + ' · ' + this.puzzle.k + ' 空格 · 已连 ' + eng.currentNumber + ' / ' + eng.total, margin, layout.topY + u(58), {
      size: u(22), color: '#9aa6c8', align: 'left', maxWidth: infoMax,
    });
  }

  _drawBoard(ctx, layout, now) {
    const u = this.u;
    const eng = this.engine;
    const board = layout.board;
    const g = this._computeGeom(board);
    if (!(g.cell > 0)) return;
    const path = eng.path;
    const total = eng.total;
    const hideNumbers = !!this.challengeMode && !!this.numbersHidden;
    const lastKey = path.length ? path[path.length - 1].r + ',' + path[path.length - 1].c : null;
    const visited = {};
    for (let i = 0; i < path.length; i++) visited[path[i].r + ',' + path[i].c] = i + 1;

    let solIndex = null;
    if (this.showAnswer && this.puzzle && this.puzzle.solution) {
      solIndex = {};
      for (let i = 0; i < this.puzzle.solution.length; i++) {
        const sp = this.puzzle.solution[i];
        solIndex[sp.r + ',' + sp.c] = i + 1;
      }
    }

    ui.fillRoundRect(ctx, board.x, board.y, board.w, board.h, u(20), COLOR.boardBg);

    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        const key = r + ',' + c;
        const cx = g.offX + (c + 0.5) * g.cell;
        const cy = g.offY + (r + 0.5) * g.cell;
        const gap = g.cell * 0.08;
        let x = g.offX + c * g.cell + gap;
        let y = g.offY + r * g.cell + gap;
        let size = g.cell - gap * 2;
        const baseSize = size;
        const radius = g.cell * 0.18;

        const step = Object.prototype.hasOwnProperty.call(visited, key) ? visited[key] : 0;
        const isVisited = step > 0;
        const raw = eng.grid[r][c];
        const isEmpty = raw === 0;
        const isLast = key === lastKey;
        const isDead = isVisited && isLast && eng.deadEnd;

        let pop = null;
        let ripple = null;
        let hint = null;
        if (this.effects) {
          for (let i = 0; i < this.effects.length; i++) {
            const e = this.effects[i];
            if (e.r !== r || e.c !== c) continue;
            if (e.type === 'pop' && (!pop || e.start > pop.start)) pop = e;
            if (e.type === 'ripple' && (!ripple || e.start > ripple.start)) ripple = e;
            if (e.type === 'hint' && (!hint || e.start > hint.start)) hint = e;
          }
        }
        if (pop) {
          const t = Math.min(1, (now - pop.start) / POP_MS);
          const scale = 1 + 0.12 * Math.sin(Math.PI * t);
          const ns = size * scale;
          x -= (ns - size) / 2;
          y -= (ns - size) / 2;
          size = ns;
        }

        ui.roundRect(ctx, x, y, size, size, radius * (size / baseSize));
        if (isVisited) {
          ctx.fillStyle = isDead ? COLOR.dead : stepColor(step, total);
          ctx.fill();
          if (isLast && !isDead) {
            ctx.lineWidth = Math.max(2, g.cell * 0.05);
            ctx.strokeStyle = '#ffffff';
            ctx.stroke();
          } else {
            ctx.lineWidth = Math.max(1, g.cell * 0.02);
            ctx.strokeStyle = 'rgba(255,255,255,0.55)';
            ctx.stroke();
          }
        } else if (isEmpty) {
          ctx.fillStyle = COLOR.cellWhite;
          ctx.fill();
          ctx.save();
          if (ctx.setLineDash) ctx.setLineDash([g.cell * 0.1, g.cell * 0.08]);
          ctx.lineWidth = Math.max(1.5, g.cell * 0.03);
          ctx.strokeStyle = COLOR.emptyStroke;
          ctx.stroke();
          ctx.restore();
        } else {
          ctx.fillStyle = COLOR.cellWhite;
          ctx.fill();
          ctx.lineWidth = Math.max(1.5, g.cell * 0.03);
          ctx.strokeStyle = raw === 1 ? COLOR.startRing : COLOR.cellWhiteStroke;
          ctx.stroke();
        }

        let label = '';
        if (isVisited) {
          label = String(isEmpty ? eng.assigned[key] : raw);
        } else if (!isEmpty) {
          label = (hideNumbers && raw !== 1) ? '?' : String(raw);
        } else if (solIndex && solIndex[key]) {
          label = String(solIndex[key]);
        } else {
          label = '?';
        }
        const fontScale = pop ? 1 + 0.12 * Math.sin(Math.PI * Math.min(1, (now - pop.start) / POP_MS)) : 1;
        const answerEmpty = !isVisited && isEmpty && solIndex && solIndex[key];
        const hiddenCell = !isVisited && !isEmpty && hideNumbers && raw !== 1;
        ctx.fillStyle = isVisited
          ? (isDead ? '#3a1420' : '#ffffff')
          : (answerEmpty ? '#0ea5c6' : ((isEmpty || hiddenCell) ? COLOR.emptyMark : COLOR.cellText));
        ctx.font = ui.font(Math.floor(g.cell * 0.42 * fontScale), 'bold');
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (isVisited && !isDead) {
          ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
          ctx.shadowBlur = 4;
          ctx.shadowOffsetY = 1;
        }
        ctx.fillText(label, cx, cy + 1);
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;

        if (ripple) {
          const t = Math.min(1, (now - ripple.start) / RIPPLE_MS);
          const rr = g.cell * (0.42 + 0.34 * t);
          ctx.save();
          ctx.globalAlpha = (1 - t) * 0.4;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(1.5, g.cell * 0.04 * (1 - t * 0.5));
          ctx.beginPath();
          ctx.arc(cx, cy, rr, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        if (hint) {
          const t = Math.min(1, (now - hint.start) / HINT_MS);
          const pulse = 0.5 + 0.5 * Math.sin(now / 150);
          ctx.save();
          ctx.globalAlpha = Math.min(1, (1 - t) * 1.8);
          ctx.strokeStyle = '#ffd166';
          ctx.lineWidth = Math.max(3, g.cell * 0.07);
          ctx.beginPath();
          ctx.arc(cx, cy, g.cell * (0.4 + 0.06 * pulse), 0, Math.PI * 2);
          ctx.stroke();
          const ringT = (t * 3) % 1;
          ctx.globalAlpha = Math.min(1, (1 - t) * 1.8) * (1 - ringT) * 0.6;
          ctx.lineWidth = Math.max(2, g.cell * 0.04);
          ctx.beginPath();
          ctx.arc(cx, cy, g.cell * (0.42 + 0.3 * ringT), 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    if (path.length >= 2) {
      ctx.save();
      ctx.strokeStyle = COLOR.trail;
      ctx.lineWidth = Math.max(4, g.cell * 0.12);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.shadowColor = COLOR.glow;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      for (let i = 0; i < path.length; i++) {
        const p = path[i];
        const px = g.offX + (p.c + 0.5) * g.cell;
        const py = g.offY + (p.r + 0.5) * g.cell;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    if (this.showAnswer && this.puzzle && this.puzzle.solution && this.puzzle.solution.length >= 2) {
      const sol = this.puzzle.solution;
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.95)';
      ctx.lineWidth = Math.max(4, g.cell * 0.1);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (ctx.setLineDash) ctx.setLineDash([g.cell * 0.18, g.cell * 0.1]);
      ctx.beginPath();
      for (let i = 0; i < sol.length; i++) {
        const p = sol[i];
        const px = g.offX + (p.c + 0.5) * g.cell;
        const py = g.offY + (p.r + 0.5) * g.cell;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      if (ctx.setLineDash) ctx.setLineDash([]);
      const first = sol[0];
      const lastP = sol[sol.length - 1];
      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.arc(g.offX + (first.c + 0.5) * g.cell, g.offY + (first.r + 0.5) * g.cell, g.cell * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(g.offX + (lastP.c + 0.5) * g.cell, g.offY + (lastP.r + 0.5) * g.cell, g.cell * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawHint(ctx, layout, now) {
    const u = this.u;
    const eng = this.engine;
    const hint = layout.hint;
    const click = this.inputMode === 'click';
    let label = '';
    let color = '#9aa6c8';
    if (this.challengeMode) {
      if (!this.numbersHidden) {
        const sec = Math.max(0, Math.ceil((this.revealUntil - now) / 1000));
        label = '记住数字！' + sec + ' 秒后全部隐藏';
        color = '#ffd166';
      } else if (eng.status === 'playing' && eng.deadEnd) {
        label = click ? '无路可走了，点上一格或“撤销”退回' : '无路可走了，拖回上一格或点“撤销”退回';
        color = '#ff8a7a';
      } else {
        label = '数字已隐藏，凭记忆从 1 连到 ' + eng.total;
        color = '#ffd166';
      }
    } else if (eng.status === 'idle') {
      label = click ? '依次点击数字 1、2、3…' : '按住数字 1，一笔连到 M';
    } else if (eng.status === 'playing' && eng.deadEnd) {
      label = click ? '无路可走了，点上一格或“撤销”退回' : '无路可走了，拖回上一格或点“撤销”退回';
      color = '#ff8a7a';
    } else if (eng.status === 'playing') {
      label = click ? '点击相邻的下一个数字继续，点上一格可撤销' : '连到下一个数字，手指拖回上一格可撤销';
    }
    if (!label) return;
    ui.text(ctx, label, hint.x + hint.w / 2, hint.y + hint.h / 2, {
      size: u(25),
      color,
      weight: this.challengeMode ? '600' : '',
      maxWidth: hint.w,
    });
  }

  _drawToolbar(ctx, layout) {
    const u = this.u;
    const tb = layout.toolbar;
    const bw = u(240);
    const bh = u(80);
    const gap = u(28);
    const totalW = bw * 2 + gap;
    const x0 = (this.W - totalW) / 2;
    const y = tb.y + (tb.h - bh) / 2;
    const hintRect = { x: x0, y, w: bw, h: bh };
    const answerRect = { x: x0 + bw + gap, y, w: bw, h: bh };
    ui.fillRoundRect(ctx, hintRect.x, hintRect.y, hintRect.w, hintRect.h, u(20), '#28324f');
    ui.text(ctx, '提示', hintRect.x + bw / 2, hintRect.y + bh / 2, {
      size: u(28), weight: '600', color: '#7dd3fc',
    });
    ui.fillRoundRect(ctx, answerRect.x, answerRect.y, answerRect.w, answerRect.h, u(20), '#28324f');
    ui.text(ctx, this.showAnswer ? '隐藏答案' : '显示答案', answerRect.x + bw / 2, answerRect.y + bh / 2, {
      size: u(28), weight: '600', color: '#7dd3fc',
    });
    this.hit.hint = hintRect;
    this.hit.answer = answerRect;
  }

  _drawWinOverlay(ctx, now) {
    const u = this.u;
    const W = this.W;
    const H = this.H;
    const elapsed = Math.max(0, now - this.winArtAt);
    const revealMs = Math.max(400, WIN_ART_DELAY - 250);
    const p = Math.min(1, elapsed / revealMs);
    const eased = 1 - Math.pow(1 - p, 3);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H * eased);
    ctx.clip();
    artwork.drawPicture(ctx, W, H, this.winTheme);
    ctx.restore();

    if (p < 1) {
      const edgeY = H * eased;
      try {
        const grad = ctx.createLinearGradient(0, edgeY - u(80), 0, edgeY + u(12));
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(1, 'rgba(255,255,255,0.55)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, edgeY - u(80), W, u(92));
      } catch (e) {}
    } else {
      if (!this._fireworks) this._fireworks = artwork.createFireworks(W, H);
      this._fireworks.update(elapsed);
      this._fireworks.draw(ctx);
    }

    const dialogReady = now >= this.winDialogAt;
    this.showWinDialog = dialogReady;
    if (!dialogReady) return;

    try {
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, 'rgba(8,12,26,0.28)');
      grad.addColorStop(1, 'rgba(8,12,26,0.62)');
      ctx.fillStyle = grad;
    } catch (e) {
      ctx.fillStyle = 'rgba(8,12,26,0.45)';
    }
    ctx.fillRect(0, 0, W, H);

    const cw = Math.min(W - u(64), u(600));
    const ch = u(430);
    const cx = (W - cw) / 2;
    const cy = (H - ch) / 2;
    ui.fillRoundRect(ctx, cx, cy, cw, ch, u(32), 'rgba(35,45,75,0.92)');
    ui.text(ctx, '恭喜过关！', W / 2, cy + u(58), { size: u(46), weight: '800', color: '#ffffff' });
    ui.text(ctx, this.winStarText, W / 2, cy + u(120), { size: u(46), color: '#ffd166' });
    ui.text(ctx, this.titleText + ' · 一笔连到了 ' + this.engine.total, W / 2, cy + u(176), {
      size: u(25), color: '#b8c2de', maxWidth: cw - u(48),
    });
    ui.text(ctx, this.winRefundText, W / 2, cy + u(214), {
      size: u(24), color: '#ffd166', maxWidth: cw - u(48),
    });

    const bw = (cw - u(72) - u(20)) / 2;
    const bh = u(84);
    const btnY = cy + ch - u(36) - bh;
    const nextLabel = this.challengeMode ? '再来一局' : (this.isLastLevel ? '完成挑战' : '下一关');
    const rNext = { x: cx + u(36), y: btnY, w: bw, h: bh };
    ui.fillGradient(ctx, rNext.x, rNext.y, bw, bh, u(22), '#ffb347', '#ff7a59');
    ui.text(ctx, nextLabel, rNext.x + bw / 2, rNext.y + bh / 2, {
      size: u(29), weight: '600', color: '#1b2440',
    });
    const rHome = { x: rNext.x + bw + u(20), y: btnY, w: bw, h: bh };
    ui.fillRoundRect(ctx, rHome.x, rHome.y, bw, bh, u(22), '#2c3757');
    ui.text(ctx, '返回主菜单', rHome.x + bw / 2, rHome.y + bh / 2, {
      size: u(29), weight: '600', color: '#e8ecf8',
    });
    this.hit.winNext = rNext;
    this.hit.winHome = rHome;
  }

  _drawLoseOverlay(ctx) {
    const u = this.u;
    const W = this.W;
    const H = this.H;
    ctx.fillStyle = 'rgba(10,14,28,0.72)';
    ctx.fillRect(0, 0, W, H);
    const cw = Math.min(W - u(64), u(600));
    const ch = u(500);
    const cx = (W - cw) / 2;
    const cy = (H - ch) / 2;
    ui.fillRoundRect(ctx, cx, cy, cw, ch, u(32), '#232d4b');
    ui.text(ctx, '挑战失败', W / 2, cy + u(56), { size: u(46), weight: '800', color: '#ff8a7a' });
    ui.drawWrapped(ctx, this.failReason, W / 2, cy + u(108), cw - u(72), u(34), {
      size: u(24), color: '#b8c2de', align: 'center',
    });

    const bw = cw - u(72);
    const bh = u(74);
    const bx = cx + u(36);
    let by = cy + u(190);
    const rRetry = { x: bx, y: by, w: bw, h: bh };
    ui.fillGradient(ctx, rRetry.x, rRetry.y, bw, bh, u(20), '#ffb347', '#ff7a59');
    ui.text(ctx, '再来一次（-5 体力）', rRetry.x + bw / 2, rRetry.y + bh / 2, {
      size: u(28), weight: '600', color: '#1b2440',
    });
    by += bh + u(14);
    const rNew = { x: bx, y: by, w: bw, h: bh };
    ui.fillRoundRect(ctx, rNew.x, rNew.y, bw, bh, u(20), '#2c3757');
    ui.text(ctx, '换个棋盘（-5 体力）', rNew.x + bw / 2, rNew.y + bh / 2, {
      size: u(28), weight: '600', color: '#e8ecf8',
    });
    by += bh + u(14);
    const rHome = { x: bx, y: by, w: bw, h: bh };
    ui.fillRoundRect(ctx, rHome.x, rHome.y, bw, bh, u(20), '#2c3757');
    ui.text(ctx, '返回主菜单', rHome.x + bw / 2, rHome.y + bh / 2, {
      size: u(28), weight: '600', color: '#e8ecf8',
    });
    this.hit.retry = rRetry;
    this.hit.newBoard = rNew;
    this.hit.failHome = rHome;
  }

  // ---------- 交互 ----------
  onTouchStart(x, y) {
    const eng = this.engine;
    if (!eng) return;
    if (eng.status === 'won') {
      if (this.showWinDialog) this._handleWinTouch(x, y);
      return;
    }
    if (eng.status === 'lost') {
      this._handleFailTouch(x, y);
      return;
    }
    if (ui.hit(this.hit.back, x, y)) {
      this.app.goHome();
      return;
    }
    if (ui.hit(this.hit.undo, x, y)) {
      this.onUndo();
      return;
    }
    if (ui.hit(this.hit.mode, x, y)) {
      this.onToggleMode();
      return;
    }
    if (ui.hit(this.hit.reset, x, y)) {
      this.onReset();
      return;
    }
    if (!this.challengeMode) {
      if (ui.hit(this.hit.hint, x, y)) {
        this.onHint();
        return;
      }
      if (ui.hit(this.hit.answer, x, y)) {
        this.onToggleAnswer();
        return;
      }
    }
    // 挑战关卡 5 秒记忆阶段禁止操作
    if (this.challengeMode && !this.numbersHidden) return;
    const cell = this._pointToCell(x, y);
    if (!cell) return;
    if (this.inputMode === 'click') {
      this._handleClick(cell);
      return;
    }
    if (eng.status === 'idle') {
      if (!eng.startAt(cell.r, cell.c)) return;
      this._addConnectEffects(cell.r, cell.c);
      sound.playConnect(1);
    } else if (eng.status === 'playing') {
      const moved = this._dragToCell(cell);
      this._handleDragResult(moved);
    }
  }

  onTouchMove(x, y) {
    if (this.inputMode === 'click') return;
    if (!this.engine || this.engine.status !== 'playing') return;
    if (this.challengeMode && !this.numbersHidden) return;
    const cell = this._pointToCell(x, y);
    if (!cell) return;
    const moved = this._dragToCell(cell);
    this._handleDragResult(moved);
  }

  onTouchEnd() {}

  _handleWinTouch(x, y) {
    if (ui.hit(this.hit.winNext, x, y)) {
      this.onNext();
    } else if (ui.hit(this.hit.winHome, x, y)) {
      this.app.goHome();
    }
  }

  _handleFailTouch(x, y) {
    if (ui.hit(this.hit.retry, x, y)) {
      this.onRetry();
    } else if (ui.hit(this.hit.newBoard, x, y)) {
      this.onNewBoard();
    } else if (ui.hit(this.hit.failHome, x, y)) {
      this.app.goHome();
    }
  }

  _handleClick(cell) {
    if (this.challengeMode && !this.numbersHidden) return;
    const eng = this.engine;
    if (eng.status === 'idle') {
      if (!eng.startAt(cell.r, cell.c)) return;
      this._addConnectEffects(cell.r, cell.c);
      sound.playConnect(1);
      return;
    }
    if (eng.status !== 'playing') return;
    const res = eng.moveTo(cell.r, cell.c);
    if (res.action === 'none' && !res.ok) {
      if (this.challengeMode) this._challengeWrong();
      return;
    }
    if (res.action === 'move') {
      this._addConnectEffects(cell.r, cell.c);
      sound.playConnect(eng.currentNumber);
    } else if (res.action === 'undo') {
      sound.playUndo();
    }
    if (eng.status === 'won') {
      this._onWin();
      return;
    }
    if (this.challengeMode && eng.deadEnd) {
      this._challengeWrong();
    }
  }

  _dragToCell(target) {
    const eng = this.engine;
    this._dragMistake = false;
    if (!eng || eng.status !== 'playing' || !target) return false;
    const last = eng.path[eng.path.length - 1];
    if (!last) return false;
    const board = this._layout().board;
    const g = this._computeGeom(board);
    if (!(g.cell > 0)) return false;
    const x0 = g.offX + (last.c + 0.5) * g.cell;
    const y0 = g.offY + (last.r + 0.5) * g.cell;
    const x1 = g.offX + (target.c + 0.5) * g.cell;
    const y1 = g.offY + (target.r + 0.5) * g.cell;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const steps = Math.max(1, Math.ceil(dist / (g.cell * 0.2)));
    const eps = 0.02;
    let moved = false;
    let prevKey = last.r + ',' + last.c;
    for (let i = 1; i <= steps; i++) {
      const px = x0 + (dx * i) / steps;
      const py = y0 + (dy * i) / steps;
      const fc = (px - g.offX) / g.cell;
      const fr = (py - g.offY) / g.cell;
      if (Math.abs(fc - Math.round(fc)) < eps && Math.abs(fr - Math.round(fr)) < eps) continue;
      const c = Math.floor(fc);
      const r = Math.floor(fr);
      if (r < 0 || r >= eng.rows || c < 0 || c >= eng.cols) continue;
      const key = r + ',' + c;
      if (key === prevKey) continue;
      prevKey = key;
      const res = eng.moveTo(r, c);
      if (res.action === 'move') {
        moved = true;
        this._addConnectEffects(r, c);
        sound.playConnect(eng.currentNumber);
      } else if (res.action === 'undo') {
        moved = true;
        sound.playUndo();
      } else if (!res.ok) {
        if (this.challengeMode) {
          this._dragMistake = true;
          break;
        }
      }
      if (eng.status === 'won') break;
    }
    return moved;
  }

  _handleDragResult(moved) {
    if (this.challengeMode && this._dragMistake) {
      this._dragMistake = false;
      this._challengeWrong();
      return;
    }
    if (!moved) return;
    if (this.engine.status === 'won') {
      this._onWin();
      return;
    }
    if (this.challengeMode && this.engine.deadEnd) {
      this._challengeWrong();
    }
  }

  _challengeWrong() {
    const eng = this.engine;
    if (!eng || !this.challengeMode) return;
    if (eng.status === 'won' || eng.status === 'lost') return;
    eng.status = 'lost';
    eng.lastReason = '连错了';
    this._onLose('连错了');
  }

  _onTimeout() {
    const eng = this.engine;
    if (!eng || eng.status === 'won' || eng.status === 'lost') return;
    eng.status = 'lost';
    eng.lastReason = '时间到';
    this._onLose('时间到');
  }

  _onWin() {
    const eng = this.engine;
    if (!eng) return;
    const now = Date.now();
    const limitMs = this.timeLimitMs || ((this.config && this.config.timeLimit) || 60) * 1000;
    const elapsedMs = this.attemptStart ? Math.max(0, now - this.attemptStart) : 0;
    const stars = scoring.computeStars(elapsedMs, limitMs);
    if (stars <= 0) {
      eng.status = 'lost';
      eng.lastReason = '时间到';
      this._onLose('时间到');
      return;
    }
    const refund = scoring.staminaRefund(stars);
    storage.addStamina(refund);
    if (this.app.invalidateStamina) this.app.invalidateStamina();
    if (this.challengeMode) {
      storage.setChallengeBest({ stars, elapsedMs });
    } else {
      storage.setStars(this.levelIndex, stars);
      const next = this.levelIndex + 1;
      if (next < LEVEL_CONFIGS.length) {
        storage.unlockLevel(next);
        storage.setCurrentLevel(next);
      }
    }
    eng.status = 'won';
    this.winStars = stars;
    this.winRefund = refund;
    this.winElapsedMs = elapsedMs;
    this.winStarText = scoring.starsToText(stars);
    this.winRefundText = '用时 ' + (elapsedMs / 1000).toFixed(1) + ' 秒 · 返还 +' + refund + ' 体力';
    this.winArtAt = now;
    this.winDialogAt = now + WIN_ART_DELAY;
    this.showWinArt = true;
    this.showWinDialog = false;
    this._fireworks = null;
    this.winTheme = this.challengeMode ? 3 : this.levelIndex;
    this.failReason = '';
    sound.playWin();
  }

  _onLose(reason) {
    const eng = this.engine;
    if (eng && eng.status !== 'lost') eng.status = 'lost';
    sound.playFail();
    const title = reason || '挑战失败';
    let detail;
    if (title === '时间到') {
      detail = '时间到！未能在 ' + (this.config ? this.config.timeLimit : 0) + ' 秒内连完（已连到 ' + eng.currentNumber + '）';
    } else if (this.challengeMode) {
      detail = '连错了！记忆模式只有一次机会，连错即失败（已连到 ' + eng.currentNumber + '）';
    } else {
      detail = title;
    }
    this.failReason = detail;
    this.showWinArt = false;
    this.showWinDialog = false;
  }

  onReset() {
    if (!this.engine) return;
    if (this.engine.status === 'won' || this.engine.status === 'lost') return;
    this.engine.reset();
    this.effects = [];
    this.showAnswer = false;
  }

  onHint() {
    if (!this.engine || this.showAnswer || this.challengeMode) return;
    if (this.engine.status === 'won' || this.engine.status === 'lost') return;
    const next = findNextHint(this.engine);
    if (!next) {
      this.app.toast('当前路线走不通了，先撤销一步');
      return;
    }
    this._clearHint();
    this.effects.push({ type: 'hint', r: next.r, c: next.c, start: Date.now() });
    sound.playHint();
  }

  onToggleAnswer() {
    if (!this.engine || this.challengeMode) return;
    if (this.engine.status === 'won' || this.engine.status === 'lost') return;
    this.showAnswer = !this.showAnswer;
    this._clearHint();
  }

  onUndo() {
    if (!this.engine || this.showAnswer) return;
    if (this.engine.status === 'lost') return;
    if (!this.engine.undoLast()) return;
    sound.playUndo();
  }

  onToggleMode() {
    const next = this.inputMode === 'click' ? 'drag' : 'click';
    this.inputMode = next;
    storage.setMode(next);
  }

  onRetry() {
    if (!this.engine) return;
    const spend = storage.spendStamina(scoring.STAMINA_COST);
    if (!spend.ok) {
      this.app.showModal('体力不足', '每次挑战需要 5 点体力。每 6 分钟恢复 1 点，每天重置为 30 点。', () => {
        this.app.goHome();
      });
      return;
    }
    if (this.app.invalidateStamina) this.app.invalidateStamina();
    this.engine.reset();
    this.effects = [];
    this.showAnswer = false;
    this._startAttempt();
  }

  onNewBoard() {
    this.loadLevel(this.challengeMode ? 0 : this.levelIndex);
  }

  onNext() {
    if (this.challengeMode) {
      this.loadLevel(0);
      return;
    }
    const next = this.levelIndex + 1;
    if (next < LEVEL_CONFIGS.length) {
      this.loadLevel(next);
    } else {
      this.app.toast('已全部通关！');
      this.app.goHome();
    }
  }
}

module.exports = { PlayScene };
