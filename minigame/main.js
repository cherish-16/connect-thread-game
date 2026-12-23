// minigame/main.js
// 小游戏主程序：单画布上的首页、关卡选择页、游戏场景与触摸事件分发。
'use strict';

const LEVEL_CONFIGS = require('../config/levels.js');
const { starsToText } = require('../game/scoring.js');
const storage = require('../utils/storage.js');
const ui = require('./ui.js');
const { PlayScene } = require('./play.js');

const HELP_TEXT = '从数字 1 开始按住滑动或依次点击，每一步只能走到周围相邻（含斜角）的格子。按 1、2、3…顺序连到最大值 M 即过关，空格可以随意连接并自动变成下一个数字。\n\n每关有时间限制，超时则挑战失败。在时间内连得越快星级越高：3 星返还全部体力（5 点），2 星返还 3 点，1 星返还 1 点。\n\n体力每天 30 点，每 6 分钟恢复 1 点，每次挑战消耗 5 点。\n\n挑战关卡（记忆模式）：开局只展示数字 5 秒，之后全部隐藏只保留 1 号方块；连错一次立即失败。';

class MiniGameApp {
  constructor(opts) {
    const o = opts || {};
    const wxApi = typeof wx !== 'undefined' ? wx : null;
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

    if (!o.noInput) this._bindInput();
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
    if (typeof wx === 'undefined') return;
    const getPoint = (e) => {
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!t) return null;
      const x = typeof t.clientX === 'number' ? t.clientX : (typeof t.pageX === 'number' ? t.pageX : t.x);
      const y = typeof t.clientY === 'number' ? t.clientY : (typeof t.pageY === 'number' ? t.pageY : t.y);
      if (typeof x !== 'number' || typeof y !== 'number') return null;
      return { x, y };
    };
    if (wx.onTouchStart) wx.onTouchStart((e) => { const p = getPoint(e); if (p) this.onTouchStart(p.x, p.y); });
    if (wx.onTouchMove) wx.onTouchMove((e) => { const p = getPoint(e); if (p) this.onTouchMove(p.x, p.y); });
    if (wx.onTouchEnd) wx.onTouchEnd((e) => { const p = getPoint(e); this.onTouchEnd(p ? p.x : 0, p ? p.y : 0); });
    if (wx.onTouchCancel) wx.onTouchCancel((e) => { const p = getPoint(e); this.onTouchEnd(p ? p.x : 0, p ? p.y : 0); });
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
    if (typeof wx !== 'undefined' && typeof wx.showModal === 'function') {
      wx.showModal({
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
    if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
      wx.showToast({ title, icon: 'none' });
    }
  }

  // ---------- 首页 ----------
  drawHome(now) {
    const ctx = this.ctx;
    if (!ctx) return;
    const u = this.u;
    const W = this.W;
    const H = this.H;
    ctx.fillStyle = '#1b2440';
    ctx.fillRect(0, 0, W, H);

    const cx = W / 2;
    let y = this.safeTop + u(90);
    const logoSize = u(170);
    ui.fillGradient(ctx, cx - logoSize / 2, y, logoSize, logoSize, u(44), '#ffb347', '#ff7a59');
    ui.text(ctx, '连', cx, y + logoSize / 2 + u(4), { size: u(110), weight: '800', color: '#1b2440' });
    y += logoSize + u(34);
    ui.text(ctx, '连了个连', cx, y, { size: u(64), weight: '800', color: '#e8ecf8' });
    y += u(56);
    ui.text(ctx, '从 1 一笔连到最大值', cx, y, { size: u(28), color: '#9aa6c8' });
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
    ui.fillRoundRect(ctx, cardX, y, cardW, cardH, u(24), '#232d4b');
    ui.text(ctx, '体力', cardX + u(28), y + u(46), { size: u(26), color: '#ffd166', align: 'left', weight: '600' });
    ui.text(ctx, st.value + ' / ' + storage.MAX_STAMINA, cardX + u(96), y + u(46), {
      size: u(34), weight: '800', color: '#e8ecf8', align: 'left',
    });
    ui.text(ctx, regenText, cardX + u(28), y + u(96), { size: u(22), color: '#9aa6c8', align: 'left' });
    const currentStars = this._homeData.currentStars;
    ui.text(ctx, '第 ' + (currentLevel + 1) + ' 关最佳', cardX + cardW - u(28), y + u(44), {
      size: u(22), color: '#9aa6c8', align: 'right',
    });
    ui.text(ctx, starsToText(currentStars), cardX + cardW - u(28), y + u(94), {
      size: u(34), color: currentStars > 0 ? '#ffd166' : '#5d688a', align: 'right',
    });
    y += cardH + u(20);
    ui.text(ctx, '每 6 分钟恢复 1 点 · 每次挑战 -5 · 3 星全额返还', cx, y, { size: u(21), color: '#7d88a8' });
    y += u(22);

    const btnX = u(56);
    const btnW = W - btnX * 2;
    const btnH = u(96);
    const gap = u(24);
    const totalH = btnH * 4 + gap * 3;
    let by = Math.max(y + u(18), H - this.safeBottom - u(36) - totalH);

    const rContinue = { x: btnX, y: by, w: btnW, h: btnH };
    ui.fillGradient(ctx, rContinue.x, rContinue.y, btnW, btnH, u(24), '#ffb347', '#ff7a59');
    ui.text(ctx, hasProgress ? '继续第 ' + (currentLevel + 1) + ' 关' : '开始游戏', cx, by + btnH / 2, {
      size: u(32), weight: '600', color: '#1b2440',
    });
    by += btnH + gap;

    const best = this._homeData.challengeBest;
    const rChallenge = { x: btnX, y: by, w: btnW, h: btnH };
    ui.fillGradient(ctx, rChallenge.x, rChallenge.y, btnW, btnH, u(24), '#7c3aed', '#38bdf8');
    ui.text(ctx, '挑战关卡（记忆模式）' + (best.stars > 0 ? ' ' + starsToText(best.stars) : ''), cx, by + btnH / 2, {
      size: u(30), weight: '600', color: '#ffffff', maxWidth: btnW - u(32),
    });
    by += btnH + gap;

    const rLevels = { x: btnX, y: by, w: btnW, h: btnH };
    ui.fillRoundRect(ctx, rLevels.x, rLevels.y, btnW, btnH, u(24), '#28324f');
    ui.text(ctx, '选择关卡（已解锁 ' + (unlocked + 1) + ' / ' + LEVEL_CONFIGS.length + '）', cx, by + btnH / 2, {
      size: u(30), weight: '600', color: '#e8ecf8',
    });
    by += btnH + gap;

    const rHelp = { x: btnX, y: by, w: btnW, h: btnH };
    ui.fillRoundRect(ctx, rHelp.x, rHelp.y, btnW, btnH, u(24), '#28324f');
    ui.text(ctx, '玩法说明', cx, by + btnH / 2, { size: u(30), weight: '600', color: '#e8ecf8' });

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
    ctx.fillStyle = '#1b2440';
    ctx.fillRect(0, 0, W, H);

    let y = this.safeTop + u(18);
    const back = { x: margin, y, w: u(120), h: u(60) };
    ui.fillRoundRect(ctx, back.x, back.y, back.w, back.h, u(16), '#28324f');
    ui.text(ctx, '‹ 返回', back.x + back.w / 2, back.y + back.h / 2, {
      size: u(26), weight: '600', color: '#e8ecf8',
    });
    this.levelBack = back;
    ui.text(ctx, '选择关卡', W / 2, y + u(30), { size: u(36), weight: '700', color: '#e8ecf8' });
    y += u(60) + u(18);

    const st = this.getStaminaState(now);
    ui.fillRoundRect(ctx, margin, y, W - margin * 2, u(112), u(22), '#232d4b');
    const colW = (W - margin * 2) / 3;
    const sx = margin;
    ui.text(ctx, (this.unlocked + 1) + ' / ' + LEVEL_CONFIGS.length, sx + colW * 0.5, y + u(42), {
      size: u(30), weight: '800', color: '#ffd166',
    });
    ui.text(ctx, '已解锁关卡', sx + colW * 0.5, y + u(80), { size: u(21), color: '#9aa6c8' });
    ui.text(ctx, this.totalStars + ' / ' + (LEVEL_CONFIGS.length * 3), sx + colW * 1.5, y + u(42), {
      size: u(30), weight: '800', color: '#ffd166',
    });
    ui.text(ctx, '累计星星', sx + colW * 1.5, y + u(80), { size: u(21), color: '#9aa6c8' });
    ui.text(ctx, '体力 ' + st.value + ' / ' + storage.MAX_STAMINA, sx + colW * 2.5, y + u(42), {
      size: u(30), weight: '800', color: '#ffd166',
    });
    ui.text(ctx, '当前体力', sx + colW * 2.5, y + u(80), { size: u(21), color: '#9aa6c8' });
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

      ui.fillRoundRect(ctx, x, cy, cardW, cardH, u(24), lv.unlocked ? '#28324f' : '#1c243d');
      if (lv.current) ui.strokeRoundRect(ctx, x, cy, cardW, cardH, u(24), '#ffb347', u(3));

      ui.text(ctx, '第 ' + lv.no + ' 关', x + u(22), cy + u(38), {
        size: u(30), weight: '700', color: lv.unlocked ? '#e8ecf8' : '#7d88a8', align: 'left',
      });
      if (!lv.unlocked) {
        ui.text(ctx, '未解锁', x + cardW - u(20), cy + u(36), {
          size: u(20), color: '#9aa6c8', align: 'right',
        });
      } else if (lv.current) {
        ui.text(ctx, '当前', x + cardW - u(20), cy + u(36), {
          size: u(20), color: '#ffb347', align: 'right',
        });
      }
      ui.text(ctx, lv.size + ' · ' + lv.k + ' 空格', x + u(22), cy + u(82), {
        size: u(23), color: lv.unlocked ? '#b8c2de' : '#6b7594', align: 'left',
      });
      ui.text(ctx, '限时 ' + lv.time, x + u(22), cy + u(116), {
        size: u(23), color: lv.unlocked ? '#7dd3fc' : '#566488', align: 'left',
      });
      ui.text(ctx, lv.starText, x + u(22), cy + u(152), {
        size: u(30), color: lv.unlocked ? '#ffd166' : '#4d5775', align: 'left',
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
