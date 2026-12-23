// pages/index/index.js
'use strict';

const LEVEL_CONFIGS = require('../../config/levels.js');
const { starsToText } = require('../../game/scoring.js');
const storage = require('../../utils/storage.js');

Page({
  data: {
    currentLevel: 0,
    unlocked: 0,
    levelCount: LEVEL_CONFIGS.length,
    hasProgress: false,
    continueLabel: '开始游戏',
    stamina: storage.MAX_STAMINA,
    staminaMax: storage.MAX_STAMINA,
    staminaFull: true,
    regenText: '',
    currentStars: 0,
    currentStarsText: '',
    challengeBestText: '',
  },

  onShow() {
    const currentLevel = Math.min(storage.getCurrentLevel(), LEVEL_CONFIGS.length - 1);
    const unlocked = Math.min(storage.getUnlockedLevel(), LEVEL_CONFIGS.length - 1);
    const hasProgress = currentLevel > 0 || unlocked > 0;
    const currentStars = storage.getStars(currentLevel);
    const challengeBest = storage.getChallengeBest();
    this.setData({
      currentLevel,
      unlocked,
      hasProgress,
      continueLabel: hasProgress ? '继续第 ' + (currentLevel + 1) + ' 关' : '开始游戏',
      currentStars,
      currentStarsText: starsToText(currentStars),
      challengeBestText: challengeBest.stars > 0 ? ' · 最佳 ' + starsToText(challengeBest.stars) : '',
    });
    this._refreshStamina();
    this._startStaminaTicker();
  },

  onHide() {
    this._stopStaminaTicker();
  },

  onUnload() {
    this._stopStaminaTicker();
  },

  _refreshStamina() {
    const st = storage.getStamina();
    const full = st.value >= storage.MAX_STAMINA;
    let regenText = '';
    if (!full) {
      const remain = storage.getRegenRemainMs();
      const sec = Math.max(0, Math.ceil(remain / 1000));
      const mm = Math.floor(sec / 60);
      const ss = sec % 60;
      regenText = (mm < 10 ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss + ' 后 +1';
    }
    this.setData({
      stamina: st.value,
      staminaMax: storage.MAX_STAMINA,
      staminaFull: full,
      regenText,
    });
  },

  _startStaminaTicker() {
    this._stopStaminaTicker();
    this._staminaTimer = setInterval(() => this._refreshStamina(), 1000);
    if (this._staminaTimer && typeof this._staminaTimer.unref === 'function') this._staminaTimer.unref();
  },

  _stopStaminaTicker() {
    if (this._staminaTimer) {
      clearInterval(this._staminaTimer);
      this._staminaTimer = null;
    }
  },

  _canPlay() {
    const st = storage.getStamina();
    if (st.value >= storage.STAMINA_COST) return true;
    wx.showModal({
      title: '体力不足',
      content: '每次挑战需要 5 点体力。每 6 分钟恢复 1 点，每天重置为 30 点。',
      showCancel: false,
      confirmText: '知道了',
    });
    return false;
  },

  onContinue() {
    if (!this._canPlay()) return;
    wx.navigateTo({
      url: '/pages/game/game?level=' + this.data.currentLevel,
    });
  },

  onSelectLevel() {
    wx.navigateTo({ url: '/pages/levels/levels' });
  },

  onChallenge() {
    if (!this._canPlay()) return;
    wx.navigateTo({ url: '/pages/game/game?challenge=1' });
  },

  onShowHelp() {
    wx.showModal({
      title: '玩法说明',
      content: '从数字 1 开始按住滑动或依次点击，每一步只能走到周围相邻（含斜角）的格子。按 1、2、3…顺序连到最大值 M 即过关，空格可以随意连接并自动变成下一个数字。\n\n每关有时间限制，超时则挑战失败。在时间内连得越快星级越高：3 星返还全部体力（5 点），2 星返还 3 点，1 星返还 1 点。\n\n体力每天 30 点，每 6 分钟恢复 1 点，每次挑战消耗 5 点。',
      showCancel: false,
      confirmText: '知道了',
    });
  },
});
