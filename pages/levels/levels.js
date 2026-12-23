// pages/levels/levels.js
// 关卡选择页：展示全部关卡（含已解锁与未解锁）、每关规格、限时与历史星级。
'use strict';

const LEVEL_CONFIGS = require('../../config/levels.js');
const { starsToText } = require('../../game/scoring.js');
const storage = require('../../utils/storage.js');

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
}

Page({
  data: {
    levels: [],
    unlocked: 0,
    current: 0,
    totalStars: 0,
    maxStars: LEVEL_CONFIGS.length * 3,
    levelCount: LEVEL_CONFIGS.length,
    stamina: storage.MAX_STAMINA,
  },

  onShow() {
    const unlocked = Math.max(0, Math.min(storage.getUnlockedLevel(), LEVEL_CONFIGS.length - 1));
    const current = Math.max(0, Math.min(storage.getCurrentLevel(), LEVEL_CONFIGS.length - 1));
    let totalStars = 0;
    const levels = LEVEL_CONFIGS.map((cfg, i) => {
      const stars = storage.getStars(i);
      totalStars += stars;
      return {
        index: i,
        no: i + 1,
        size: cfg.rows + '×' + cfg.cols,
        k: cfg.k,
        time: formatTime(cfg.timeLimit),
        stars,
        starText: starsToText(stars),
        unlocked: i <= unlocked,
        current: i === current,
      };
    });
    const st = storage.getStamina();
    this.setData({
      levels,
      unlocked,
      current,
      totalStars,
      stamina: st.value,
    });
  },

  onTapLevel(e) {
    const idx = parseInt(e.currentTarget.dataset.index, 10);
    if (isNaN(idx) || idx < 0 || idx >= LEVEL_CONFIGS.length) return;
    if (idx > this.data.unlocked) {
      if (typeof wx !== 'undefined' && wx.showToast) {
        wx.showToast({ title: '通关上一关后解锁', icon: 'none' });
      }
      return;
    }
    if (storage.getStamina().value < storage.STAMINA_COST) {
      if (typeof wx !== 'undefined' && wx.showModal) {
        wx.showModal({
          title: '体力不足',
          content: '每次挑战需要 5 点体力。每 6 分钟恢复 1 点，每天重置为 30 点。',
          showCancel: false,
          confirmText: '知道了',
        });
      }
      return;
    }
    wx.navigateTo({ url: '/pages/game/game?level=' + idx });
  },
});
