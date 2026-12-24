// minigame/main.js
// 小游戏主程序：单画布上的首页、关卡选择页、游戏场景与触摸事件分发。
'use strict';

const LEVEL_CONFIGS = require('../config/levels.js');
const { starsToText } = require('../game/scoring.js');
const storage = require('../utils/storage.js');
const ui = require('./ui.js');
const platform = require('./platform.js');
const { PlayScene } = require('./play.js');

const HELP_TEXT = '从数字 1 开始按住滑动或依次点击，每一步只能走到周围相邻（含斜角）的格子。按 1、2、3…顺序连到最大值 M 即过关，空格可以随意连接并自动变成下一个数字。\n\n每关有时间限制，超时则挑战失败。在时间内连得越快星级越高：3 星返还全部体力（5 点），2 星返还 3 点，1 星返还 1 点。\n\n体力每天 30 点，每 6 分钟恢复 1 点，每次挑战消耗 5 点。\n\n挑战关卡（记忆模式）：开局只展示数字 5 秒，之后全部隐藏只保留 1 号方块；连错一次立即失败。';

class MiniGameApp {
  constructor(opts) {
    const o = opts || {};
    const wxApi = platform.getApi();
    this.canvas = o.canvas || (wxApi && wxApi.createCanvas ? wxApi.createCanvas() : null);
    let win = o.windowInfo || null;
    if (!win && wxApi) {
      try {
        win = wxApi.getWindowInfo ? wxApi.getWindowInfo() : null;
      } catch (e) {
        win = null;
      }
      if (!win || !win.windowWidth) {
        try {
          win = wxApi.getSystemInfoSync ? wxApi.getSystemInfoSync() : null;
        } catch (e) {
          win = null;
        }
      }
    }
    if (!win) win = { windowWidth: 375, windowHeight: 667, pixelRatio: 1, statusBarHeight: 20 };
    this.W = win.windowWidth || win.screenWidth || 375;
    this.H = win.windowHeight || win.screenHeight || 667;
    const dpr = win.pixelRatio || 1;
    if (this.canvas) {
      this.canvas.width = Math.round(this.W * dpr);
      this.canvas.height = Math.round(this.H * dpr);
      this.ctx = this.canvas.getContext('2d');
      if (this.ctx && typeof this.ctx.scale === 'function') this.ctx.scale(dpr, dpr);
    } else {
      this.ctx = null;
    }
    const safeArea = win.safeArea;
    this.safeTop = safeArea && typeof safeArea.top === 'number'
      ? safeArea.top
      : (win.statusBarHeight || 20);
    this.safeBottom = safeArea && typeof safeArea.bottom === 'number'
      ? Math.max(0, this.H - safeArea.bottom)
      : 0;
    this.u = (v) => (v * this.W) / 750;

    this.scene = 'home';
    this.now = Date.now();
    this.play = new PlayScene(this);
    this.homeButtons = {};
    this.levelCards = [];
    this.levelBack = null;
    this.levelsArea = { top: 0, bottom: 0 };
    this.levelsData = [];
    this.levelsScroll = 0;
    this.levelsMaxScroll = 0;
    this._levelTouch = null;
    this._running = false;
    this._staminaSnap = null;
    this._staminaSnapAt = 0;
    this._homeData = null;
    this._refreshHomeData();
    this._logoImg = null;
    this._logoReady = false;
    this._loadLogo();

    if (!o.noInput) this._bindInput();
  }

  _loadLogo() {
    const api = platform.getApi();
    if (!api || typeof api.createImage !== 'function') return;
    try {
      const img = api.createImage();
      img.onload = () => { this._logoReady = true; };
      img.onerror = () => { this._logoReady = false; };
      img.src = 'images/logo.jpg';
      this._logoImg = img;
    } catch (e) {
      this._logoImg = null;
    }
  }

  // 缓存体力读数，避免每帧都同步读本地存储
  getStaminaState(now) {
    if (!this._staminaSnap || now - this._staminaSnapAt > 250) {
      const st = storage.getStamina(now);
      this._staminaSnap = { value: st.value, lastRegenAt: st.lastRegenAt };
      this._staminaSnapAt = now;
    }
    return this._staminaSnap;
  }

  invalidateStamina() {
    this._staminaSnap = null;
  }

  _regenRemain(st, now) {
    if (st.value >= storage.MAX_STAMINA) return 0;
    return Math.max(0, st.lastRegenAt + storage.STAMINA_REGEN_MS - now);
  }

  _refreshHomeData() {
    const currentLevel = this._currentLevel();
    const unlocked = Math.max(0, Math.min(storage.getUnlockedLevel(), LEVEL_CONFIGS.length - 1));
    this._homeData = {
      currentLevel,
      unlocked,
      hasProgress: currentLevel > 0 || unlocked > 0,
      currentStars: storage.getStars(currentLevel),
      challengeBest: storage.getChallengeBest(),
    };
  }

  _bindInput() {
    const api = platform.getApi();
    if (!api) return;
    const getPoint = (e) => {
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!t) return null;
      const x = typeof t.clientX === 'number' ? t.clientX : (typeof t.pageX === 'number' ? t.pageX : t.x);
      const y = typeof t.clientY === 'number' ? t.clientY : (typeof t.pageY === 'number' ? t.pageY : t.y);
      if (typeof x !== 'number' || typeof y !== 'number') return null;
      return { x, y };
    };
    if (api.onTouchStart) api.onTouchStart((e) => { const p = getPoint(e); if (p) this.onTouchStart(p.x, p.y); });
    if (api.onTouchMove) api.onTouchMove((e) => { const p = getPoint(e); if (p) this.onTouchMove(p.x, p.y); });
    if (api.onTouchEnd) api.onTouchEnd((e) => { const p = getPoint(e); this.onTouchEnd(p ? p.x : 0, p ? p.y : 0); });
    if (api.onTouchCancel) api.onTouchCancel((e) => { const p = getPoint(e); this.onTouchEnd(p ? p.x : 0, p ? p.y : 0); });
  }

  start() {
    if (this._running) return;
    this._running = true;
    const schedule = (cb) => {
      if (this.canvas && typeof this.canvas.requestAnimationFrame === 'function') {
        return this.canvas.requestAnimationFrame(cb);
      }
      if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(cb);
      return setTimeout(cb, 16);
    };
    const loop = () => {
      if (!this._running) return;
      this.tick();
      schedule(loop);
    };
    schedule(loop);
  }

  tick() {
    const now = Date.now();
    this.now = now;
    try {
      if (this.scene === 'game') {
        this.play.update(now);
        this.play.draw(now);
      } else if (this.scene === 'levels') {
        this.drawLevels(now);
      } else {
        this.drawHome(now);
      }
    } catch (e) {
      if (typeof console !== 'undefined') console.error('[minigame] tick error', e);
    }
  }

  // ---------- 场景切换 ----------
  goHome() {
    this._refreshHomeData();
    this.invalidateStamina();
    this.scene = 'home';
  }

  goLevels() {
    this._refreshLevels();
    this.scene = 'levels';
  }

  openGame(levelIndex, challenge) {
    if (!this._canPlay()) return;
    this.play.challengeMode = !!challenge;
    if (this.play.loadLevel(levelIndex)) this.scene = 'game';
  }

  _currentLevel() {
    return Math.min(storage.getCurrentLevel(), LEVEL_CONFIGS.length - 1);
  }

  _canPlay() {
    const st = storage.getStamina();
    if (st.value >= storage.STAMINA_COST) return true;
    this.showModal('体力不足', '每次挑战需要 5 点体力。每 6 分钟恢复 1 点，每天重置为 30 点。');
    return false;
  }

  showModal(title, content, onConfirm) {
    const api = platform.getApi();
    if (api && typeof api.showModal === 'function') {
      api.showModal({
        title,
        content,
        showCancel: false,
        confirmText: '知道了',
        success: () => { if (onConfirm) onConfirm(); },
      });
    } else if (onConfirm) {
      onConfirm();
    }
  }

  toast(title) {
    const api = platform.getApi();
    if (api && typeof api.showToast === 'function') {
      api.showToast({ title, icon: 'none' });
    }
  }

  // ---------- 首页 ----------
  drawHome(now) {
    const ctx = this.ctx;
    if (!ctx) return;
    const u = this.u;
    const W = this.W;
    const H = this.H;
    ctx.fillStyle = '#fdf8f1';
    ctx.fillRect(0, 0, W, H);

    // 柔和的浅色光晕背景，营造轻松治愈的氛围
    try {
      const g1 = ctx.createRadialGradient(W * 0.15, H * 0.12, 0, W * 0.15, H * 0.12, W * 0.6);
      g1.addColorStop(0, 'rgba(255, 224, 196, 0.55)');
      g1.addColorStop(1, 'rgba(255, 224, 196, 0)');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, W, H);
      const g2 = ctx.createRadialGradient(W * 0.9, H * 0.85, 0, W * 0.9, H * 0.85, W * 0.65);
      g2.addColorStop(0, 'rgba(198, 228, 255, 0.5)');
      g2.addColorStop(1, 'rgba(198, 228, 255, 0)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, W, H);
    } catch (e) {}

    const cx = W / 2;
    let y = this.safeTop + u(90);
    const logoSize = u(170);
    const logoX = cx - logoSize / 2;
    const logoR = u(44);
    if (this._logoReady && this._logoImg && typeof ctx.drawImage === 'function') {
      // 以方形居中裁切绘制 4:3 的图标图片，圆角卡片衬托
      ui.fillRoundRect(ctx, logoX, y, logoSize, logoSize, logoR, '#fff7ec');
      ctx.save();
      ui.roundRect(ctx, logoX, y, logoSize, logoSize, logoR);
      ctx.clip();
      const img = this._logoImg;
      const iw = img.width || 1;
      const ih = img.height || 1;
      const side = Math.min(iw, ih);
      const sx = (iw - side) / 2;
      const sy = (ih - side) / 2;
      ctx.drawImage(img, sx, sy, side, side, logoX, y, logoSize, logoSize);
      ctx.restore();
      ui.strokeRoundRect(ctx, logoX, y, logoSize, logoSize, logoR, '#f0e4d4', u(2));
    } else {
      ui.fillGradient(ctx, logoX, y, logoSize, logoSize, logoR, '#ffc56e', '#ff8f70');
      ui.text(ctx, '连', cx, y + logoSize / 2 + u(4), { size: u(110), weight: '800', color: '#ffffff' });
    }
    y += logoSize + u(34);
    ui.text(ctx, '连不了个线', cx, y, { size: u(64), weight: '800', color: '#3d4a63' });
    y += u(56);
    ui.text(ctx, '从 1 一笔连到最大值', cx, y, { size: u(28), color: '#8b98ad' });
    y += u(48);

    const currentLevel = this._homeData.currentLevel;
    const unlocked = this._homeData.unlocked;
    const st = this.getStaminaState(now);
    const full = st.value >= storage.MAX_STAMINA;
    let regenText = '体力已满';
    if (!full) {
      regenText = ui.formatClock(this._regenRemain(st, now)) + ' 后 +1';
    }
    const hasProgress = this._homeData.hasProgress;

    const cardX = u(48);
    const cardW = W - cardX * 2;
    const cardH = u(140);
    ui.fillRoundRect(ctx, cardX, y, cardW, cardH, u(24), '#ffffff');
    ui.strokeRoundRect(ctx, cardX, y, cardW, cardH, u(24), '#f0e8dc', u(2));
    ui.text(ctx, '⚡ 体力', cardX + u(28), y + u(46), { size: u(26), color: '#e8933a', align: 'left', weight: '600' });
    const staminaLabelW = ui.measure(ctx, '⚡ 体力', u(26), '600');
    ui.text(ctx, st.value + ' / ' + storage.MAX_STAMINA, cardX + u(28) + staminaLabelW + u(14), y + u(46), {
      size: u(34), weight: '800', color: '#3d4a63', align: 'left',
    });
    ui.text(ctx, regenText, cardX + u(28), y + u(96), { size: u(22), color: '#8b98ad', align: 'left' });
    const currentStars = this._homeData.currentStars;
    ui.text(ctx, '第 ' + (currentLevel + 1) + ' 关最佳', cardX + cardW - u(28), y + u(46), {
      size: u(22), color: '#8b98ad', align: 'right',
    });
    ui.text(ctx, starsToText(currentStars), cardX + cardW - u(28), y + u(94), {
      size: u(34), color: currentStars > 0 ? '#f5a623' : '#d3dbe6', align: 'right',
    });
    y += cardH + u(20);
    ui.text(ctx, '每 6 分钟恢复 1 点 · 每次挑战 -5 · 3 星全额返还', cx, y, { size: u(21), color: '#9aa7bb' });
    y += u(22);

    const btnX = u(56);
    const btnW = W - btnX * 2;
    const btnH = u(96);
    const gap = u(24);
    const totalH = btnH * 4 + gap * 3;
    let by = Math.max(y + u(18), H - this.safeBottom - u(36) - totalH);

    const rContinue = { x: btnX, y: by, w: btnW, h: btnH };
    ui.fillGradient(ctx, rContinue.x, rContinue.y, btnW, btnH, u(24), '#ffc56e', '#ff8f70');
    ui.text(ctx, hasProgress ? '继续第 ' + (currentLevel + 1) + ' 关' : '开始游戏', cx, by + btnH / 2, {
      size: u(32), weight: '700', color: '#ffffff',
    });
    by += btnH + gap;

    const best = this._homeData.challengeBest;
    const rChallenge = { x: btnX, y: by, w: btnW, h: btnH };
    ui.fillGradient(ctx, rChallenge.x, rChallenge.y, btnW, btnH, u(24), '#a78bfa', '#7dd3fc');
    ui.text(ctx, '挑战关卡（记忆模式）' + (best.stars > 0 ? ' ' + starsToText(best.stars) : ''), cx, by + btnH / 2, {
      size: u(30), weight: '700', color: '#ffffff', maxWidth: btnW - u(32),
    });
    by += btnH + gap;

    const rLevels = { x: btnX, y: by, w: btnW, h: btnH };
    ui.fillRoundRect(ctx, rLevels.x, rLevels.y, btnW, btnH, u(24), '#ffffff');
    ui.strokeRoundRect(ctx, rLevels.x, rLevels.y, btnW, btnH, u(24), '#e8eef6', u(2));
    ui.text(ctx, '选择关卡（已解锁 ' + (unlocked + 1) + ' / ' + LEVEL_CONFIGS.length + '）', cx, by + btnH / 2, {
      size: u(30), weight: '600', color: '#4a5b78',
    });
    by += btnH + gap;

    const rHelp = { x: btnX, y: by, w: btnW, h: btnH };
    ui.fillRoundRect(ctx, rHelp.x, rHelp.y, btnW, btnH, u(24), '#ffffff');
    ui.strokeRoundRect(ctx, rHelp.x, rHelp.y, btnW, btnH, u(24), '#e8eef6', u(2));
    ui.text(ctx, '玩法说明', cx, by + btnH / 2, { size: u(30), weight: '600', color: '#4a5b78' });

    this.homeButtons = { continue: rContinue, challenge: rChallenge, levels: rLevels, help: rHelp };
  }

  // ---------- 关卡选择页 ----------
  _refreshLevels() {
    const unlocked = Math.max(0, Math.min(storage.getUnlockedLevel(), LEVEL_CONFIGS.length - 1));
    const current = Math.max(0, Math.min(storage.getCurrentLevel(), LEVEL_CONFIGS.length - 1));
    let totalStars = 0;
    this.levelsData = LEVEL_CONFIGS.map((cfg, i) => {
      const stars = storage.getStars(i);
      totalStars += stars;
      return {
        index: i,
        no: i + 1,
        size: cfg.rows + '×' + cfg.cols,
        k: cfg.k,
        time: ui.formatClock(cfg.timeLimit * 1000),
        stars,
        starText: starsToText(stars),
        unlocked: i <= unlocked,
        current: i === current,
      };
    });
    this.unlocked = unlocked;
    this.totalStars = totalStars;
    this.levelsScroll = 0;
  }

  drawLevels(now) {
    const ctx = this.ctx;
    if (!ctx) return;
    const u = this.u;
    const W = this.W;
    const H = this.H;
    const margin = u(32);
    ctx.fillStyle = '#fdf8f1';
    ctx.fillRect(0, 0, W, H);

    let y = this.safeTop + u(18);
    const back = { x: margin, y, w: u(120), h: u(60) };
    ui.fillRoundRect(ctx, back.x, back.y, back.w, back.h, u(16), '#ffffff');
    ui.strokeRoundRect(ctx, back.x, back.y, back.w, back.h, u(16), '#e8eef6', u(2));
    ui.text(ctx, '‹ 返回', back.x + back.w / 2, back.y + back.h / 2, {
      size: u(26), weight: '600', color: '#4a5b78',
    });
    this.levelBack = back;
    ui.text(ctx, '选择关卡', W / 2, y + u(30), { size: u(36), weight: '700', color: '#3d4a63' });
    y += u(60) + u(18);

    const st = this.getStaminaState(now);
    ui.fillRoundRect(ctx, margin, y, W - margin * 2, u(112), u(22), '#ffffff');
    ui.strokeRoundRect(ctx, margin, y, W - margin * 2, u(112), u(22), '#f0e8dc', u(2));
    const colW = (W - margin * 2) / 3;
    const sx = margin;
    ui.text(ctx, (this.unlocked + 1) + ' / ' + LEVEL_CONFIGS.length, sx + colW * 0.5, y + u(42), {
      size: u(30), weight: '800', color: '#e8933a',
    });
    ui.text(ctx, '已解锁关卡', sx + colW * 0.5, y + u(80), { size: u(21), color: '#8b98ad' });
    ui.text(ctx, this.totalStars + ' / ' + (LEVEL_CONFIGS.length * 3), sx + colW * 1.5, y + u(42), {
      size: u(30), weight: '800', color: '#e8933a',
    });
    ui.text(ctx, '累计星星', sx + colW * 1.5, y + u(80), { size: u(21), color: '#8b98ad' });
    ui.text(ctx, '体力 ' + st.value + ' / ' + storage.MAX_STAMINA, sx + colW * 2.5, y + u(42), {
      size: u(30), weight: '800', color: '#e8933a',
    });
    ui.text(ctx, '当前体力', sx + colW * 2.5, y + u(80), { size: u(21), color: '#8b98ad' });
    y += u(112) + u(16);

    const areaTop = y;
    const areaBottom = H - this.safeBottom - u(16);
    this.levelsArea = { top: areaTop, bottom: areaBottom };
    const gap = u(18);
    const cols = 2;
    const cardW = (W - margin * 2 - gap) / cols;
    const cardH = u(180);
    const rowGap = u(18);
    const count = this.levelsData.length;
    const rows = Math.ceil(count / cols);
    const contentH = rows * cardH + (rows - 1) * rowGap;
    this.levelsMaxScroll = Math.max(0, contentH - (areaBottom - areaTop));
    if (this.levelsScroll > this.levelsMaxScroll) this.levelsScroll = this.levelsMaxScroll;
    if (this.levelsScroll < 0) this.levelsScroll = 0;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, areaTop, W, areaBottom - areaTop);
    ctx.clip();
    const cards = [];
    for (let i = 0; i < count; i++) {
      const lv = this.levelsData[i];
      const row = Math.floor(i / cols);
      const col = i % cols;
      const x = margin + col * (cardW + gap);
      const cy = areaTop + row * (cardH + rowGap) - this.levelsScroll;
      if (cy + cardH < areaTop || cy > areaBottom) continue;
      const rect = { x, y: cy, w: cardW, h: cardH, index: i };
      cards.push(rect);

      ui.fillRoundRect(ctx, x, cy, cardW, cardH, u(24), lv.unlocked ? '#ffffff' : '#f2ede5');
      if (lv.current) ui.strokeRoundRect(ctx, x, cy, cardW, cardH, u(24), '#ff9f5a', u(3));
      else if (lv.unlocked) ui.strokeRoundRect(ctx, x, cy, cardW, cardH, u(24), '#e8eef6', u(2));

      ui.text(ctx, '第 ' + lv.no + ' 关', x + u(22), cy + u(38), {
        size: u(30), weight: '700', color: lv.unlocked ? '#3d4a63' : '#a8b2c2', align: 'left',
      });
      if (!lv.unlocked) {
        ui.text(ctx, '未解锁', x + cardW - u(20), cy + u(36), {
          size: u(20), color: '#b3bccb', align: 'right',
        });
      } else if (lv.current) {
        ui.text(ctx, '当前', x + cardW - u(20), cy + u(36), {
          size: u(20), color: '#ff9f5a', align: 'right',
        });
      }
      ui.text(ctx, lv.size + ' · ' + lv.k + ' 空格', x + u(22), cy + u(82), {
        size: u(23), color: lv.unlocked ? '#7d8ca3' : '#b3bccb', align: 'left',
      });
      ui.text(ctx, '限时 ' + lv.time, x + u(22), cy + u(116), {
        size: u(23), color: lv.unlocked ? '#4aa3d8' : '#c0c8d5', align: 'left',
      });
      ui.text(ctx, lv.starText, x + u(22), cy + u(152), {
        size: u(30), color: lv.unlocked ? '#f5a623' : '#d6dde6', align: 'left',
      });
    }
    ctx.restore();
    this.levelCards = cards;
  }

  _onTapLevel(index) {
    const lv = this.levelsData[index];
    if (!lv) return;
    if (!lv.unlocked) {
      this.toast('通关上一关后解锁');
      return;
    }
    if (!this._canPlay()) return;
    this.openGame(index, false);
  }

  // ---------- 触摸分发 ----------
  onTouchStart(x, y) {
    if (this.scene === 'home') {
      const b = this.homeButtons;
      if (ui.hit(b.continue, x, y)) {
        if (!this._canPlay()) return;
        this.openGame(this._currentLevel(), false);
      } else if (ui.hit(b.challenge, x, y)) {
        if (!this._canPlay()) return;
        this.openGame(0, true);
      } else if (ui.hit(b.levels, x, y)) {
        this.goLevels();
      } else if (ui.hit(b.help, x, y)) {
        this.showModal('玩法说明', HELP_TEXT);
      }
      return;
    }
    if (this.scene === 'levels') {
      this._levelTouch = { startX: x, startY: y, moved: false, startScroll: this.levelsScroll };
      return;
    }
    if (this.scene === 'game') {
      this.play.onTouchStart(x, y);
    }
  }

  onTouchMove(x, y) {
    if (this.scene === 'levels' && this._levelTouch) {
      const t = this._levelTouch;
      const dx = x - t.startX;
      const dy = y - t.startY;
      if (!t.moved && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) t.moved = true;
      if (t.moved) {
        const next = t.startScroll - dy;
        this.levelsScroll = Math.max(0, Math.min(this.levelsMaxScroll, next));
      }
      return;
    }
    if (this.scene === 'game') {
      this.play.onTouchMove(x, y);
    }
  }

  onTouchEnd(x, y) {
    if (this.scene === 'levels' && this._levelTouch) {
      const t = this._levelTouch;
      this._levelTouch = null;
      if (t.moved) return;
      if (ui.hit(this.levelBack, x, y)) {
        this.goHome();
        return;
      }
      if (y < this.levelsArea.top || y > this.levelsArea.bottom) return;
      for (let i = 0; i < this.levelCards.length; i++) {
        const c = this.levelCards[i];
        if (ui.hit(c, x, y)) {
          this._onTapLevel(c.index);
          return;
        }
      }
      return;
    }
    if (this.scene === 'game') {
      this.play.onTouchEnd(x, y);
    }
  }
}

let instance = null;

function start() {
  if (instance) return instance;
  instance = new MiniGameApp();
  instance.start();
  return instance;
}

module.exports = { MiniGameApp, start };
