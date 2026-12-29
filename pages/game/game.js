// pages/game/game.js
'use strict';

const LEVEL_CONFIGS = require('../../config/levels.js');
const CHALLENGE_CONFIG = require('../../config/challenge.js');
const generator = require('../../game/generator.js');
const { Engine } = require('../../game/engine.js');
const { findNextHint } = require('../../game/solver.js');
const artwork = require('../../game/artwork.js');
const { resolveDragCell } = require('../../game/drag.js');
const scoring = require('../../game/scoring.js');
const storage = require('../../utils/storage.js');
const sound = require('../../utils/sound.js');

const COLOR = {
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
const WIN_ART_DELAY = 1600; // 图片揭示动画时长（毫秒）

function effectDuration(e) {
  if (e.type === 'pop') return POP_MS;
  if (e.type === 'hint') return HINT_MS;
  return RIPPLE_MS;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// 第 step 步（从 1 开始）连上后的颜色：沿色相环渐变的彩虹色
// 第 step 步（从 1 开始）连上后的颜色：与过关拼图共用的彩虹渐变（柔和浅色）
function stepColor(step, total) {
  return artwork.stepColor(step, total);
}

Page({
  data: {
    levelIndex: 0,
    titleText: '第 1 关',
    challenge: false,
    memoryCountdown: 0,
    rows: 3,
    cols: 3,
    k: 0,
    total: 9,
    currentNumber: 0,
    status: 'idle',
    deadEnd: false,
    showResult: false,
    showWinArt: false,
    showWinDialog: false,
    showAnswer: false,
    isLastLevel: false,
    failReason: '',
    stamina: storage.MAX_STAMINA,
    timeText: '00:00',
    timeWarn: false,
    stars: 0,
    starText: '',
    refundText: '',
    winBg: '',
    mode: 'click',       // click: 依次点击数字；drag: 按住滑动
    idleHint: '依次点击数字 1、2、3…',
    deadHint: '无路可走了，点上一格或“撤销”退回',
    playingHint: '点击相邻的下一个数字继续，点上一格可撤销',
  },

  onLoad(options) {
    const opts = options || {};
    const isChallenge = opts.challenge === '1' || opts.challenge === 1 || opts.challenge === true;
    const level = parseInt(opts.level, 10);
    const levelIndex = isNaN(level) ? 0 : Math.max(0, Math.min(level, LEVEL_CONFIGS.length - 1));
    this.challengeMode = isChallenge;
    this._pendingLevel = isChallenge ? 0 : levelIndex;
    this._numbersHidden = false;
    this._revealUntil = 0;
    this._destroyed = false;
    this.effects = [];
    this._frameScheduled = false;
    this._artRunning = false;
    this._winTimer = null;
    this._winGrid = null;
    this._timerId = null;
    this.attemptStart = 0;
    this.timeLimitMs = 0;
    this.inputMode = storage.getMode();
    this.showAnswer = false;
    this._applyMode();
  },

  _applyMode() {
    const isClick = this.inputMode === 'click';
    this.setData({
      mode: this.inputMode,
      idleHint: isClick ? '依次点击数字 1、2、3…' : '按住数字 1，一笔连到 M',
      deadHint: isClick ? '无路可走了，点上一格或“撤销”退回' : '无路可走了，拖回上一格或点“撤销”退回',
      playingHint: isClick ? '点击相邻的下一个数字继续，点上一格可撤销' : '连到下一个数字，手指拖回上一格可撤销',
    });
  },

  onReady() {
    this._initCanvas(0);
  },

  onUnload() {
    this._destroyed = true;
    this._stopTimer();
    this._stopArtAnimation();
    if (this._winTimer) {
      clearTimeout(this._winTimer);
      this._winTimer = null;
    }
    if (this.ctx && this.canvas && this.canvas.cancelAnimationFrame && this._rafId) {
      try { this.canvas.cancelAnimationFrame(this._rafId); } catch (e) {}
    }
    if (this._rafId) clearTimeout(this._rafId);
  },

  _initCanvas(attempt) {
    if (this._destroyed) return;
    const tries = attempt || 0;
    const query = wx.createSelectorQuery().in(this);
    query.select('#board').fields({ node: true, size: true });
    query.select('#board').boundingClientRect();
    query.exec((res) => {
      if (this._destroyed) return;
      const nodeInfo = res && res[0];
      const rect = res && res[1];
      if (!nodeInfo || !nodeInfo.node || !(nodeInfo.width > 0) || !(nodeInfo.height > 0)) {
        if (tries < 60) {
          setTimeout(() => this._initCanvas(tries + 1), 50);
        } else {
          console.error('[game] canvas init failed', res);
        }
        return;
      }
      const canvas = nodeInfo.node;
      let dpr = 1;
      try {
        const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
        dpr = win.pixelRatio || 1;
      } catch (e) {
        dpr = 1;
      }
      this._dpr = dpr;
      canvas.width = Math.round(nodeInfo.width * dpr);
      canvas.height = Math.round(nodeInfo.height * dpr);
      const ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);
      this.canvas = canvas;
      this.ctx = ctx;
      this.width = nodeInfo.width;
      this.height = nodeInfo.height;
      this.rectLeft = rect ? rect.left : 0;
      this.rectTop = rect ? rect.top : 0;
      this.loadLevel(this._pendingLevel || 0);
    });
  },

  // 过关图片画布位于 wx:if 中，需要等节点渲染后再获取（拿不到节点时重试几次）
  _initArtCanvas(callback, attempt) {
    const cb = callback || function () {};
    if (this._destroyed) return;
    const tries = attempt || 0;
    const query = wx.createSelectorQuery().in(this);
    query.select('#artCanvas').fields({ node: true, size: true, rect: true });
    query.exec((res) => {
      if (this._destroyed) return;
      const info = res && res[0];
      try {
        if (info && info.node && info.width > 0 && info.height > 0) {
          const dpr = this._dpr || 1;
          const canvas = info.node;
          canvas.width = Math.round(info.width * dpr);
          canvas.height = Math.round(info.height * dpr);
          const ctx = canvas.getContext('2d');
          if (ctx && typeof ctx.createLinearGradient === 'function') {
            ctx.scale(dpr, dpr);
            this.artCanvas = canvas;
            this.artCtx = ctx;
            this.artW = info.width;
            this.artH = info.height;
          }
        }
      } catch (e) {
        this.artCtx = null;
      }
      if (!this.artCtx && tries < 10) {
        setTimeout(() => this._initArtCanvas(cb, tries + 1), 50);
        return;
      }
      cb();
    });
  },

  // 过关拼图用的数字网格：已连上的格子取动态数字（含空格填充值），未连上的数字格取原数字
  _buildGrid() {
    const puzzle = this.puzzle;
    if (!puzzle) return null;
    const eng = this.engine;
    const rows = puzzle.rows;
    const cols = puzzle.cols;
    const grid = [];
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) {
        const raw = puzzle.grid[r][c];
        if (raw === 0) {
          const key = r + ',' + c;
          row.push(eng && eng.assigned && eng.assigned[key] ? eng.assigned[key] : 0);
        } else {
          row.push(raw);
        }
      }
      grid.push(row);
    }
    return grid;
  },

  loadLevel(levelIndex) {
    const isChallenge = !!this.challengeMode;
    const index = isChallenge
      ? 0
      : Math.max(0, Math.min(levelIndex, LEVEL_CONFIGS.length - 1));
    const cfg = isChallenge ? CHALLENGE_CONFIG : LEVEL_CONFIGS[index];
    // 每次开始一关消耗 5 点体力；体力不足则提示并返回主菜单
    const spend = storage.spendStamina(scoring.STAMINA_COST);
    if (!spend.ok) {
      this._staminaInsufficient();
      return false;
    }
    const puzzle = generator.generate(cfg.rows, cfg.cols, cfg.k);
    this.levelIndex = index;
    this.config = cfg;
    this.puzzle = puzzle;
    this.engine = new Engine(puzzle);
    this.effects = [];
    this.showAnswer = false;
    this._numbersHidden = false;
    this._stopArtAnimation();
    if (this._winTimer) {
      clearTimeout(this._winTimer);
      this._winTimer = null;
    }
    if (!isChallenge) storage.setCurrentLevel(index);
    this.setData({
      levelIndex: index,
      titleText: isChallenge ? '挑战关卡' : '第 ' + (index + 1) + ' 关',
      challenge: isChallenge,
      memoryCountdown: 0,
      rows: cfg.rows,
      cols: cfg.cols,
      k: cfg.k,
      total: puzzle.maxValue,
      currentNumber: 0,
      status: 'idle',
      deadEnd: false,
      showResult: false,
      showWinArt: false,
      showWinDialog: false,
      showAnswer: false,
      isLastLevel: !isChallenge && index >= LEVEL_CONFIGS.length - 1,
      failReason: '',
      stamina: spend.value,
      timeText: '',
      timeWarn: false,
      stars: 0,
      starText: '',
      refundText: '',
      winBg: '',
    });
    this._startTimer();
    this.draw();
    return true;
  },

  // ---------- 倒计时 ----------
  _startTimer() {
    this._stopTimer();
    this.attemptStart = Date.now();
    this.timeLimitMs = (this.config && this.config.timeLimit ? this.config.timeLimit : 60) * 1000;
    this._numbersHidden = false;
    if (this.challengeMode) {
      const revealMs = CHALLENGE_CONFIG.revealMs || 5000;
      this._revealUntil = this.attemptStart + revealMs;
      this.setData({ memoryCountdown: Math.ceil(revealMs / 1000) });
    } else {
      this._revealUntil = 0;
      if (this.data.memoryCountdown) this.setData({ memoryCountdown: 0 });
    }
    this._updateTimeDisplay();
    this._timerId = setInterval(() => this._tickTimer(), 250);
    // Node 测试环境下避免定时器阻止进程退出
    if (this._timerId && typeof this._timerId.unref === 'function') this._timerId.unref();
  },

  _stopTimer() {
    if (this._timerId) {
      clearInterval(this._timerId);
      this._timerId = null;
    }
  },

  _updateTimeDisplay() {
    if (!this.attemptStart || !this.timeLimitMs) return 0;
    const left = Math.max(0, this.attemptStart + this.timeLimitMs - Date.now());
    const sec = Math.ceil(left / 1000);
    const mm = Math.floor(sec / 60);
    const ss = sec % 60;
    const text = (mm < 10 ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss;
    const warn = left <= 10000;
    if (text !== this.data.timeText || warn !== this.data.timeWarn) {
      this.setData({ timeText: text, timeWarn: warn });
    }
    return left;
  },

  _updateMemoryCountdown(now) {
    if (!this.challengeMode || this._numbersHidden) return;
    const left = this._revealUntil - now;
    if (left > 0) {
      const sec = Math.ceil(left / 1000);
      if (this.data.memoryCountdown !== sec) this.setData({ memoryCountdown: sec });
    } else {
      // 5 秒到：隐藏全部数字（绘制时仅保留 1 号方块）
      this._numbersHidden = true;
      this.setData({ memoryCountdown: 0 });
      this.draw();
    }
  },

  _tickTimer() {
    if (this._destroyed || !this.engine) {
      this._stopTimer();
      return;
    }
    if (this.engine.status === 'won' || this.engine.status === 'lost') {
      this._stopTimer();
      return;
    }
    this._updateMemoryCountdown(Date.now());
    const left = this._updateTimeDisplay();
    if (left <= 0) {
      this._stopTimer();
      this._onTimeout();
    }
  },

  _onTimeout() {
    const eng = this.engine;
    if (!eng || eng.status === 'won' || eng.status === 'lost') return;
    eng.status = 'lost';
    eng.lastReason = '时间到';
    this._sync();
    this.draw();
    this._onLose('时间到');
  },

  _staminaInsufficient() {
    if (typeof wx !== 'undefined' && typeof wx.showModal === 'function') {
      wx.showModal({
        title: '体力不足',
        content: '每次挑战需要 5 点体力。每 6 分钟恢复 1 点，每天重置为 30 点。',
        showCancel: false,
        confirmText: '返回主菜单',
        success: () => this.onBackHome(),
      });
    }
  },

  // ---------- 动效调度 ----------
  _hasActiveEffects() {
    if (!this.effects || !this.effects.length) return false;
    const now = Date.now();
    for (let i = 0; i < this.effects.length; i++) {
      const e = this.effects[i];
      if (now - e.start < effectDuration(e)) return true;
    }
    return false;
  },

  _clearHint() {
    if (!this.effects) return;
    this.effects = this.effects.filter((e) => e.type !== 'hint');
  },

  _addConnectEffects(r, c) {
    const now = Date.now();
    this.effects.push({ type: 'pop', r, c, start: now });
    this.effects.push({ type: 'ripple', r, c, start: now });
  },

  _scheduleFrame() {
    if (this._frameScheduled || this._destroyed) return;
    this._frameScheduled = true;
    const run = () => {
      this._frameScheduled = false;
      if (this._destroyed) return;
      this.draw();
    };
    if (this.canvas && this.canvas.requestAnimationFrame) {
      this._rafId = this.canvas.requestAnimationFrame(run);
    } else {
      this._rafId = setTimeout(run, 16);
    }
  },

  // ---------- 绘制 ----------
  // 格子允许按行/列方向适度拉伸（最大 1.3 倍），让棋盘尽量铺满画布
  _computeGeom() {
    const W = this.width || 0;
    const H = this.height || 0;
    const rows = this.puzzle ? this.puzzle.rows : 1;
    const cols = this.puzzle ? this.puzzle.cols : 1;
    const pad = 10;
    let cellW = Math.max(0, (W - pad * 2) / cols);
    let cellH = Math.max(0, (H - pad * 2) / rows);
    const base = Math.min(cellW, cellH);
    if (base > 0) {
      const cap = base * 1.3;
      if (cellW > cap) cellW = cap;
      if (cellH > cap) cellH = cap;
    }
    const gridW = cellW * cols;
    const gridH = cellH * rows;
    return {
      cell: Math.min(cellW, cellH),
      cellW,
      cellH,
      offX: (W - gridW) / 2,
      offY: (H - gridH) / 2,
      rows,
      cols,
    };
  },

  draw() {
    if (!this.ctx || !this.engine) return;
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const g = this._computeGeom();
    if (!(g.cell > 0)) return;
    const eng = this.engine;
    const path = eng.path;
    const total = eng.total;
    const hideNumbers = !!this.challengeMode && !!this._numbersHidden;
    const now = Date.now();
    const lastKey = path.length ? path[path.length - 1].r + ',' + path[path.length - 1].c : null;
    const visited = {};
    for (let i = 0; i < path.length; i++) visited[path[i].r + ',' + path[i].c] = i + 1;

    // 清理过期动效
    if (this.effects && this.effects.length) {
      this.effects = this.effects.filter((e) => now - e.start < effectDuration(e));
    }

    // 答案预览：解路径的格子索引（用于空格的答案数字）
    let solIndex = null;
    if (this.showAnswer && this.puzzle && this.puzzle.solution) {
      solIndex = {};
      for (let i = 0; i < this.puzzle.solution.length; i++) {
        const sp = this.puzzle.solution[i];
        solIndex[sp.r + ',' + sp.c] = i + 1;
      }
    }

    ctx.clearRect(0, 0, W, H);
    roundRect(ctx, 0, 0, W, H, 20);
    ctx.fillStyle = COLOR.boardBg;
    ctx.fill();

    // 格子
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        const key = r + ',' + c;
        const cx = g.offX + (c + 0.5) * g.cellW;
        const cy = g.offY + (r + 0.5) * g.cellH;
        const gapX = g.cellW * 0.08;
        const gapY = g.cellH * 0.08;
        let x = g.offX + c * g.cellW + gapX;
        let y = g.offY + r * g.cellH + gapY;
        let sizeW = g.cellW - gapX * 2;
        let sizeH = g.cellH - gapY * 2;
        const radius = g.cell * 0.18;

        const step = Object.prototype.hasOwnProperty.call(visited, key) ? visited[key] : 0;
        const isVisited = step > 0;
        const raw = eng.grid[r][c];
        const isEmpty = raw === 0;
        const isLast = key === lastKey;
        const isDead = isVisited && isLast && eng.deadEnd;

        // 每个格子的弹跳动效（最近一次）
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
          // 连上时“略微变大再回弹”，形成一格一格的连接感
          const t = Math.min(1, (now - pop.start) / POP_MS);
          const scale = 1 + 0.12 * Math.sin(Math.PI * t);
          const nsW = sizeW * scale;
          const nsH = sizeH * scale;
          x -= (nsW - sizeW) / 2;
          y -= (nsH - sizeH) / 2;
          sizeW = nsW;
          sizeH = nsH;
        }

        // 格子底色
        roundRect(ctx, x, y, sizeW, sizeH, radius * ((sizeW + sizeH) / (g.cellW + g.cellH - (gapX + gapY) * 2)));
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
          ctx.setLineDash([g.cell * 0.1, g.cell * 0.08]);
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

        // 数字
        let text = '';
        if (isVisited) {
          text = String(isEmpty ? eng.assigned[key] : raw);
        } else if (!isEmpty) {
          // 挑战关卡：5 秒后隐藏所有数字，仅保留 1 号方块
          text = (hideNumbers && raw !== 1) ? '?' : String(raw);
        } else if (solIndex && solIndex[key]) {
          text = String(solIndex[key]);
        } else {
          text = '?';
        }
        const fontScale = pop ? 1 + 0.12 * Math.sin(Math.PI * Math.min(1, (now - pop.start) / POP_MS)) : 1;
        const answerEmpty = !isVisited && isEmpty && solIndex && solIndex[key];
        const hiddenCell = !isVisited && !isEmpty && hideNumbers && raw !== 1;
        ctx.fillStyle = isVisited
          ? (isDead ? '#3a1420' : '#ffffff')
          : (answerEmpty ? '#0ea5c6' : ((isEmpty || hiddenCell) ? COLOR.emptyMark : COLOR.cellText));
        ctx.font = 'bold ' + Math.floor(g.cell * 0.42 * fontScale) + 'px -apple-system, "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (isVisited && !isDead) {
          ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
          ctx.shadowBlur = 4;
          ctx.shadowOffsetY = 1;
        }
        ctx.fillText(text, cx, cy + 1);
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;

        // 扩散光环（柔和的连接反馈）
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

        // 提示光环：下一步该点的格子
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
          // 外圈扩散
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

    // 连线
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
        const px = g.offX + (p.c + 0.5) * g.cellW;
        const py = g.offY + (p.r + 0.5) * g.cellH;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 显示答案：在棋盘上叠加一条完整的解路径
    if (this.showAnswer && this.puzzle && this.puzzle.solution && this.puzzle.solution.length >= 2) {
      const sol = this.puzzle.solution;
      const total = sol.length;
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.95)';
      ctx.lineWidth = Math.max(4, g.cell * 0.1);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.setLineDash([g.cell * 0.18, g.cell * 0.1]);
      ctx.beginPath();
      for (let i = 0; i < sol.length; i++) {
        const p = sol[i];
        const px = g.offX + (p.c + 0.5) * g.cellW;
        const py = g.offY + (p.r + 0.5) * g.cellH;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      // 起点 / 终点标记
      const first = sol[0];
      const lastP = sol[total - 1];
      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.arc(g.offX + (first.c + 0.5) * g.cellW, g.offY + (first.r + 0.5) * g.cellH, g.cell * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(g.offX + (lastP.c + 0.5) * g.cellW, g.offY + (lastP.r + 0.5) * g.cellH, g.cell * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (this._hasActiveEffects()) this._scheduleFrame();
  },

  // ---------- 过关图片动画 ----------
  _startArtAnimation() {
    const delay = this.winDialogDelay != null ? this.winDialogDelay : WIN_ART_DELAY;
    // 无论动画是否成功，弹窗都保证按时出现
    if (this._winTimer) clearTimeout(this._winTimer);
    this._winTimer = setTimeout(() => {
      this._winTimer = null;
      if (this._destroyed) return;
      this._revealWinDialog();
    }, delay);

    const ctx = this.artCtx;
    if (!ctx) {
      // 没有画布就直接弹窗，不让玩家干等
      if (this._winTimer) {
        clearTimeout(this._winTimer);
        this._winTimer = null;
      }
      if (!this._destroyed) this._revealWinDialog();
      return;
    }
    this._artRunning = true;
    this._artStart = Date.now();
    try {
      this._artFireworks = artwork.createFireworks(this.artW, this.artH);
    } catch (e) {
      this._artRunning = false;
    }
    const loop = () => {
      if (!this._artRunning || this._destroyed) return;
      try {
        this._drawArtFrame(Date.now() - this._artStart);
      } catch (e) {
        // 旧基础库若缺少某些 Canvas API，停止动画即可，不影响弹窗
        this._stopArtAnimation();
        return;
      }
      if (this._artRunning) {
        if (this.artCanvas && this.artCanvas.requestAnimationFrame) {
          this._artRaf = this.artCanvas.requestAnimationFrame(loop);
        } else {
          this._artRaf = setTimeout(loop, 33);
        }
      }
    };
    loop();
  },

  // 弹出过关弹窗：先把画布当前画面导出为图片作为弹窗背景，
  // 再隐藏画布（Canvas 为原生组件，重叠时会盖住/拦截普通 view 的按钮）。
  _revealWinDialog() {
    if (this._destroyed) return;
    let done = false;
    const finish = (bgPath) => {
      if (done) return;
      done = true;
      if (this._destroyed) return;
      this._stopArtAnimation();
      const patch = { showWinDialog: true };
      if (bgPath) patch.winBg = bgPath;
      this.setData(patch);
    };
    const canExport = typeof wx !== 'undefined' &&
      typeof wx.canvasToTempFilePath === 'function' && this.artCanvas;
    if (canExport) {
      try {
        // 导出异常时兜底：最多等待 300ms 也照常弹窗
        setTimeout(() => finish(''), 300);
        wx.canvasToTempFilePath({
          canvas: this.artCanvas,
          success: (res) => finish(res && res.tempFilePath ? res.tempFilePath : ''),
          fail: () => finish(''),
        });
        return;
      } catch (e) {
        // fallthrough
      }
    }
    finish('');
  },

  _stopArtAnimation() {
    this._artRunning = false;
    if (this._artRaf) {
      if (this.artCanvas && this.artCanvas.cancelAnimationFrame) {
        try { this.artCanvas.cancelAnimationFrame(this._artRaf); } catch (e) {}
      } else {
        clearTimeout(this._artRaf);
      }
      this._artRaf = null;
    }
  },

  _drawArtFrame(t) {
    const ctx = this.artCtx;
    if (!ctx) return;
    const w = this.artW;
    const h = this.artH;
    const revealMs = Math.max(400, (this.winDialogDelay != null ? this.winDialogDelay : WIN_ART_DELAY) - 250);
    const p = Math.min(1, t / revealMs);
    const eased = 1 - Math.pow(1 - p, 3);
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h * eased);
    ctx.clip();
    const gridDrawn = artwork.drawGridPicture(ctx, w, h, this._winGrid, this.challengeMode ? 3 : this.levelIndex);
    if (!gridDrawn) artwork.drawPicture(ctx, w, h, this.challengeMode ? 3 : this.levelIndex);
    ctx.restore();

    if (p < 1) {
      // 揭示边界的光带
      const edgeY = h * eased;
      const g = ctx.createLinearGradient(0, edgeY - 40, 0, edgeY + 6);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(1, 'rgba(255,255,255,0.55)');
      ctx.fillStyle = g;
      ctx.fillRect(0, edgeY - 40, w, 46);
    } else if (this._artFireworks) {
      this._artFireworks.update(t);
      this._artFireworks.draw(ctx);
    }
  },

  // ---------- 坐标换算 ----------
  _getTouchPoint(touch) {
    if (!touch) return null;
    if (typeof touch.x === 'number' && typeof touch.y === 'number') {
      return { x: touch.x, y: touch.y };
    }
    const cx = typeof touch.clientX === 'number' ? touch.clientX : touch.pageX;
    const cy = typeof touch.clientY === 'number' ? touch.clientY : touch.pageY;
    if (typeof cx !== 'number' || typeof cy !== 'number') return null;
    return { x: cx - (this.rectLeft || 0), y: cy - (this.rectTop || 0) };
  },

  _touchToCell(touch) {
    const pt = this._getTouchPoint(touch);
    if (!pt || !this.puzzle) return null;
    const g = this._computeGeom();
    if (!(g.cell > 0)) return null;
    const c = Math.floor((pt.x - g.offX) / g.cellW);
    const r = Math.floor((pt.y - g.offY) / g.cellH);
    if (r < 0 || r >= g.rows || c < 0 || c >= g.cols) return null;
    return { r, c };
  },

  // 触摸点的连续网格坐标（以格为单位），用于拖动时的防误触解析
  _touchToGrid(touch) {
    const pt = this._getTouchPoint(touch);
    if (!pt || !this.puzzle) return null;
    const g = this._computeGeom();
    if (!(g.cell > 0)) return null;
    return {
      fc: (pt.x - g.offX) / g.cellW,
      fr: (pt.y - g.offY) / g.cellH,
    };
  },

  _dragToCell(target) {
    const eng = this.engine;
    this._dragMistake = false;
    if (!eng || eng.status !== 'playing' || !target) return false;
    const last = eng.path[eng.path.length - 1];
    if (!last) return false;
    const g = this._computeGeom();
    if (!(g.cell > 0)) return false;
    const x0 = g.offX + (last.c + 0.5) * g.cellW;
    const y0 = g.offY + (last.r + 0.5) * g.cellH;
    const x1 = g.offX + (target.c + 0.5) * g.cellW;
    const y1 = g.offY + (target.r + 0.5) * g.cellH;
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
      const fc = (px - g.offX) / g.cellW;
      const fr = (py - g.offY) / g.cellH;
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
        // 挑战关卡：拖到错误的格子立即判负
        if (this.challengeMode) {
          this._dragMistake = true;
          break;
        }
      }
      if (eng.status === 'won') break;
    }
    return moved;
  },

  // 拖动结束后的统一结算：挑战关卡连错或走进死路立即失败
  _handleDragResult(moved) {
    if (this.challengeMode && this._dragMistake) {
      this._dragMistake = false;
      this._challengeWrong();
      return;
    }
    if (!moved) return;
    this._sync();
    this.draw();
    if (this.engine.status === 'won') {
      this._onWin();
      return;
    }
    if (this.challengeMode && this.engine.deadEnd) {
      this._challengeWrong();
    }
  },

  // 挑战关卡（记忆模式）只有一次机会：连错一步立即失败
  _challengeWrong() {
    const eng = this.engine;
    if (!eng || !this.challengeMode) return;
    if (eng.status === 'won' || eng.status === 'lost') return;
    this._stopTimer();
    eng.status = 'lost';
    eng.lastReason = '连错了';
    this._sync();
    this.draw();
    this._onLose('连错了');
  },

  // ---------- 交互 ----------
  onTouchStart(e) {
    if (!this.engine) return;
    if (this.showAnswer) return;
    if (this.engine.status === 'won' || this.engine.status === 'lost') return;
    // 挑战关卡的 5 秒记忆阶段禁止操作，隐藏数字后才能开始连线
    if (this.challengeMode && !this._numbersHidden) return;
    const t = e.touches && e.touches[0];
    if (!t) return;
    const cell = this._touchToCell(t);
    if (!cell) return;
    if (this.inputMode === 'click') {
      this._handleClick(cell);
      return;
    }
    if (this.engine.status === 'idle') {
      if (!this.engine.startAt(cell.r, cell.c)) return;
      this._addConnectEffects(cell.r, cell.c);
      sound.playConnect(1);
      this._sync();
      this.draw();
    } else if (this.engine.status === 'playing') {
      const grid = this._touchToGrid(t);
      const target = grid ? resolveDragCell(this.engine, grid.fc, grid.fr) : null;
      if (!target) return;
      const moved = this._dragToCell(target);
      this._handleDragResult(moved);
    }
  },

  _handleClick(cell) {
    if (this.challengeMode && !this._numbersHidden) return;
    const eng = this.engine;
    if (eng.status === 'idle') {
      if (!eng.startAt(cell.r, cell.c)) return;
      this._addConnectEffects(cell.r, cell.c);
      sound.playConnect(1);
      this._sync();
      this.draw();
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
      this._sync();
      this.draw();
      this._onWin();
      return;
    }
    // 挑战关卡：点错数字或走进死路立即失败
    if (this.challengeMode && eng.deadEnd) {
      this._challengeWrong();
      return;
    }
    // 普通关卡走入死路不直接判负：保留当前连线，提示玩家点上一格或“撤销”退回
    this._sync();
    this.draw();
  },

  onTouchMove(e) {
    if (this.inputMode === 'click') return;
    if (this.showAnswer) return;
    if (this.challengeMode && !this._numbersHidden) return;
    if (!this.engine || this.engine.status !== 'playing') return;
    const t = e.touches && e.touches[0];
    if (!t) return;
    const grid = this._touchToGrid(t);
    if (!grid) return;
    // 拖动模式的落点解析：斜向越过正交格时优先连斜角目标，避免误触旁边格子
    const target = resolveDragCell(this.engine, grid.fc, grid.fr);
    if (!target) return;
    const moved = this._dragToCell(target);
    this._handleDragResult(moved);
  },

  onTouchEnd() {
    // 松手/抬起不再直接判负：连线保持当前进度，可以继续拖动、点上一格或“撤销”退回
  },

  _sync() {
    const eng = this.engine;
    this._clearHint();
    this.setData({
      currentNumber: eng.currentNumber,
      status: eng.status,
      deadEnd: eng.deadEnd,
    });
  },

  _onWin() {
    const eng = this.engine;
    if (!eng) return;
    this._stopTimer();
    const limitMs = this.timeLimitMs || ((this.config && this.config.timeLimit) || 60) * 1000;
    const elapsedMs = this.attemptStart ? Math.max(0, Date.now() - this.attemptStart) : 0;
    const stars = scoring.computeStars(elapsedMs, limitMs);
    if (stars <= 0) {
      // 倒计时刚好走完，按超时失败处理
      eng.status = 'lost';
      eng.lastReason = '时间到';
      this._sync();
      this.draw();
      this._onLose('时间到');
      return;
    }
    const refund = scoring.staminaRefund(stars);
    const st = storage.addStamina(refund);
    const elapsedSec = (elapsedMs / 1000).toFixed(1);

    if (this.challengeMode) {
      // 挑战关卡不影响主线进度，单独记录最佳成绩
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
    this._winGrid = this._buildGrid();
    sound.playWin();
    // 等 artOverlay 里的 canvas 渲染出来后再取节点开始动画（setData 回调在视图渲染后触发）
    this.setData({
      status: 'won',
      deadEnd: false,
      showResult: true,
      showWinArt: true,
      showWinDialog: false,
      failReason: '',
      stamina: st.value,
      stars,
      starText: scoring.starsToText(stars),
      refundText: '用时 ' + elapsedSec + ' 秒 · 返还 +' + refund + ' 体力',
      winBg: '',
    }, () => {
      if (this._destroyed) return;
      this._initArtCanvas(() => {
        if (this._destroyed) return;
        this._startArtAnimation();
      });
    });
  },

  _onLose(reason) {
    this._stopTimer();
    sound.playFail();
    const eng = this.engine;
    const title = reason || '挑战失败';
    let detail;
    if (title === '时间到') {
      detail = '时间到！未能在 ' + (this.config ? this.config.timeLimit : 0) + ' 秒内连完（已连到 ' + eng.currentNumber + '）';
    } else if (this.challengeMode) {
      detail = '连错了！记忆模式只有一次机会，连错即失败（已连到 ' + eng.currentNumber + '）';
    } else {
      detail = title;
    }
    this.setData({
      status: 'lost',
      deadEnd: false,
      showResult: true,
      showWinArt: false,
      showWinDialog: false,
      failReason: detail,
      stars: 0,
      starText: '',
      refundText: '',
    });
  },

  // ---------- 按钮 ----------
  // 重置当前连线（同一次挑战内，倒计时不会重置，防止拖延时间）
  onReset() {
    if (!this.engine) return;
    if (this.engine.status === 'won' || this.engine.status === 'lost') return;
    this.engine.reset();
    this.effects = [];
    this.showAnswer = false;
    this._stopArtAnimation();
    if (this._winTimer) {
      clearTimeout(this._winTimer);
      this._winTimer = null;
    }
    this.setData({
      currentNumber: 0,
      status: 'idle',
      deadEnd: false,
      showResult: false,
      showWinArt: false,
      showWinDialog: false,
      showAnswer: false,
      failReason: '',
      stars: 0,
      starText: '',
      refundText: '',
    });
    this.draw();
  },

  // 提示：高亮下一步应该点击的格子
  onHint() {
    if (!this.engine || this.showAnswer) return;
    if (this.challengeMode) return;
    if (this.engine.status === 'won' || this.engine.status === 'lost') return;
    const next = findNextHint(this.engine);
    if (!next) {
      if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({ title: '当前路线走不通了，先撤销一步', icon: 'none' });
      }
      return;
    }
    this._clearHint();
    this.effects.push({ type: 'hint', r: next.r, c: next.c, start: Date.now() });
    sound.playHint();
    this.draw();
    if (this._hasActiveEffects()) this._scheduleFrame();
  },

  // 显示/隐藏答案
  onToggleAnswer() {
    if (!this.engine) return;
    if (this.challengeMode) return;
    if (this.engine.status === 'won' || this.engine.status === 'lost') return;
    this.showAnswer = !this.showAnswer;
    this._clearHint();
    this.setData({ showAnswer: this.showAnswer });
    this.draw();
  },

  onUndo() {
    if (!this.engine) return;
    if (this.showAnswer) return;
    if (this.engine.status === 'lost') return;
    if (!this.engine.undoLast()) return;
    sound.playUndo();
    this.setData({
      showResult: false,
      failReason: '',
    });
    this._sync();
    this.draw();
  },

  onToggleMode() {
    const next = this.inputMode === 'click' ? 'drag' : 'click';
    this.inputMode = next;
    storage.setMode(next);
    this._applyMode();
  },

  // 失败/超时后再来一次：重新消耗 5 点体力，重开本关倒计时与连线
  onRetry() {
    if (!this.engine) return;
    const spend = storage.spendStamina(scoring.STAMINA_COST);
    if (!spend.ok) {
      this._staminaInsufficient();
      return;
    }
    this.engine.reset();
    this.effects = [];
    this.showAnswer = false;
    this._stopArtAnimation();
    if (this._winTimer) {
      clearTimeout(this._winTimer);
      this._winTimer = null;
    }
    this.setData({
      currentNumber: 0,
      status: 'idle',
      deadEnd: false,
      showResult: false,
      showWinArt: false,
      showWinDialog: false,
      showAnswer: false,
      failReason: '',
      stamina: spend.value,
      stars: 0,
      starText: '',
      refundText: '',
      winBg: '',
    });
    this._startTimer();
    this.draw();
  },

  onNewBoard() {
    this.loadLevel(this.challengeMode ? 0 : this.levelIndex);
  },

  onNext() {
    if (this.challengeMode) {
      this.loadLevel(0);
      return;
    }
    const next = this.levelIndex + 1;
    if (next < LEVEL_CONFIGS.length) {
      this.loadLevel(next);
    } else {
      wx.showToast({ title: '已全部通关！', icon: 'success' });
      this.setData({ showResult: false, showWinArt: false, showWinDialog: false });
    }
  },

  onBackHome() {
    wx.navigateBack({
      fail: () => wx.reLaunch({ url: '/pages/index/index' }),
    });
  },
});
