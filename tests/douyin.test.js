// tests/douyin.test.js
// 模拟抖音小游戏 tt API，验证平台适配层（tt 优先）与触摸/存储链路可用。
'use strict';

const test = require('node:test');
const assert = require('node:assert');

function createMockCtx() {
  const noop = () => {};
  return {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
    globalAlpha: 1, shadowColor: '', shadowBlur: 0, shadowOffsetY: 0,
    lineJoin: '', lineCap: '',
    scale: noop, clearRect: noop, fillRect: noop, fillText: noop,
    beginPath: noop, moveTo: noop, lineTo: noop, arc: noop, arcTo: noop, closePath: noop,
    quadraticCurveTo: noop, bezierCurveTo: noop,
    fill: noop, stroke: noop, save: noop, restore: noop, setLineDash: noop,
    rect: noop, clip: noop,
    measureText: (s) => ({ width: String(s).length * 12 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
  };
}

function setupDouyinEnv() {
  const store = {};
  const handlers = {};
  const calls = { toast: [], modal: [] };
  const canvas = { width: 0, height: 0, getContext: () => createMockCtx() };
  global.tt = {
    getStorageSync: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : ''),
    setStorageSync: (k, v) => { store[k] = v; },
    createCanvas: () => canvas,
    getWindowInfo: () => ({
      windowWidth: 375, windowHeight: 667, pixelRatio: 2, statusBarHeight: 20,
      safeArea: { top: 20, bottom: 667 },
    }),
    getSystemInfoSync: () => ({
      windowWidth: 375, windowHeight: 667, pixelRatio: 2, statusBarHeight: 20,
      safeArea: { top: 20, bottom: 667 },
    }),
    onTouchStart: (fn) => { handlers.start = fn; },
    onTouchMove: (fn) => { handlers.move = fn; },
    onTouchEnd: (fn) => { handlers.end = fn; },
    onTouchCancel: (fn) => { handlers.cancel = fn; },
    showToast: (o) => calls.toast.push(o),
    showModal: (o) => calls.modal.push(o),
  };
  delete global.wx;
  return { store, handlers, calls, canvas };
}

test('抖音适配：API 优先使用 tt，存储读写走 tt 并正常进入游戏', () => {
  const env = setupDouyinEnv();
  const platform = require('../minigame/platform.js');
  const storage = require('../utils/storage.js');
  const sound = require('../utils/sound.js');
  const { MiniGameApp } = require('../minigame/main.js');

  assert.strictEqual(platform.getApi(), global.tt);
  storage._resetMemory();
  storage.setCurrentLevel(2);
  assert.strictEqual(env.store.ctl_current_level, 2);
  const spend = storage.spendStamina(5);
  assert.strictEqual(spend.ok, true);
  assert.strictEqual(env.store.ctl_stamina.value, 25);

  // 没有 WebAudio 时音效静默降级，不抛异常
  sound.playConnect(1);
  sound.playWin();

  const app = new MiniGameApp();
  app.tick();
  assert.ok(env.handlers.start && env.handlers.end);
  assert.strictEqual(app.scene, 'home');
  const r = app.homeButtons.continue;
  const x = r.x + r.w / 2;
  const y = r.y + r.h / 2;
  env.handlers.start({ touches: [{ clientX: x, clientY: y }] });
  env.handlers.end({ changedTouches: [{ clientX: x, clientY: y }] });
  assert.strictEqual(app.scene, 'game');
  assert.ok(app.play.engine);

  // 返回主菜单，再进入选关页测试 tt.showToast
  app.goHome();
  app.tick();
  const lvBtn = app.homeButtons.levels;
  const lx = lvBtn.x + lvBtn.w / 2;
  const ly = lvBtn.y + lvBtn.h / 2;
  env.handlers.start({ touches: [{ clientX: lx, clientY: ly }] });
  env.handlers.end({ changedTouches: [{ clientX: lx, clientY: ly }] });
  assert.strictEqual(app.scene, 'levels');
  app.tick();
  const locked = app.levelCards.find((c) => !app.levelsData[c.index].unlocked);
  assert.ok(locked);
  env.handlers.start({ touches: [{ clientX: locked.x + 10, clientY: locked.y + 10 }] });
  env.handlers.end({ changedTouches: [{ clientX: locked.x + 10, clientY: locked.y + 10 }] });
  assert.strictEqual(app.scene, 'levels');
  assert.ok(env.calls.toast.length >= 1);
});
