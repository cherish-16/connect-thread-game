// tests/platform.test.js
// 验证跨平台适配层：同一份代码在微信小游戏（wx）与抖音小游戏（tt）环境下都能工作。
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const platform = require('../utils/platform.js');
const storage = require('../utils/storage.js');
const sound = require('../utils/sound.js');
const { MiniGameApp } = require('../minigame/main.js');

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

function createMockCanvas() {
  const ctx = createMockCtx();
  return { width: 0, height: 0, getContext: () => ctx };
}

function createMockAudioContext() {
  const param = () => ({ setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} });
  return {
    currentTime: 0,
    state: 'running',
    destination: {},
    createOscillator: () => ({
      type: '',
      frequency: param(),
      connect: () => {},
      start: () => {},
      stop: () => {},
    }),
    createGain: () => ({ gain: param(), connect: () => {} }),
  };
}

function installTtMock() {
  const calls = { storage: {}, touch: {}, modal: [], toast: [], audioCtx: 0 };
  const canvas = createMockCanvas();
  global.tt = {
    createCanvas: () => canvas,
    getSystemInfoSync: () => ({
      windowWidth: 390, windowHeight: 844, pixelRatio: 3, statusBarHeight: 47,
      safeArea: { top: 47, bottom: 810 },
    }),
    onTouchStart: (fn) => { calls.touch.start = fn; },
    onTouchMove: (fn) => { calls.touch.move = fn; },
    onTouchEnd: (fn) => { calls.touch.end = fn; },
    onTouchCancel: (fn) => { calls.touch.cancel = fn; },
    getStorageSync: (k) => calls.storage[k],
    setStorageSync: (k, v) => { calls.storage[k] = v; },
    showModal: (o) => { calls.modal.push(o); },
    showToast: (o) => { calls.toast.push(o); },
    createWebAudioContext: () => { calls.audioCtx++; return createMockAudioContext(); },
  };
  return { calls, canvas };
}

function clearGlobals() {
  delete global.tt;
  delete global.wx;
}

test('平台适配：无 wx/tt 的 Node 环境安全降级', () => {
  clearGlobals();
  assert.strictEqual(platform.getApi(), null);
  assert.strictEqual(platform.getPlatformName(), 'none');
  assert.strictEqual(platform.createCanvas(), null);
  assert.strictEqual(platform.getWindowInfo(), null);
  assert.strictEqual(platform.createWebAudioContext(), null);
  assert.strictEqual(platform.showModal({ title: 't' }), false);
  assert.strictEqual(platform.showToast({ title: 't' }), false);
  storage._resetMemory();
  storage.setCurrentLevel(2);
  assert.strictEqual(storage.getCurrentLevel(), 2);
});

test('平台适配：仅存在 tt 时识别为抖音小游戏并调用 tt 接口', (t) => {
  clearGlobals();
  const { calls, canvas } = installTtMock();
  t.after(clearGlobals);
  assert.strictEqual(platform.getPlatformName(), 'douyin');
  assert.strictEqual(platform.getApi(), global.tt);
  assert.strictEqual(platform.createCanvas(), canvas);
  const win = platform.getWindowInfo();
  assert.strictEqual(win.windowWidth, 390);
  assert.strictEqual(typeof win.getWindowInfo, 'undefined');
  platform.showModal({ title: '标题', content: '内容' });
  platform.showToast({ title: '提示', icon: 'none' });
  assert.strictEqual(calls.modal.length, 1);
  assert.strictEqual(calls.modal[0].title, '标题');
  assert.strictEqual(calls.toast.length, 1);
});

test('平台适配：tt 环境下本地存储走 tt.setStorageSync / tt.getStorageSync', (t) => {
  clearGlobals();
  const { calls } = installTtMock();
  t.after(clearGlobals);
  storage._resetMemory();
  storage.setCurrentLevel(5);
  storage.setMode('drag');
  assert.strictEqual(calls.storage.ctl_current_level, 5);
  assert.strictEqual(calls.storage.ctl_input_mode, 'drag');
  assert.strictEqual(storage.getCurrentLevel(), 5);
  assert.strictEqual(storage.getMode(), 'drag');
});

test('平台适配：tt 环境下音效走 tt.createWebAudioContext 合成', (t) => {
  clearGlobals();
  const { calls } = installTtMock();
  t.after(clearGlobals);
  sound.playConnect(3);
  assert.ok(calls.audioCtx >= 1);
});

test('平台适配：抖音环境下 MiniGameApp 使用 tt.createCanvas 与 tt 触摸事件', (t) => {
  clearGlobals();
  const { calls, canvas } = installTtMock();
  t.after(clearGlobals);
  storage._resetMemory();
  const app = new MiniGameApp();
  assert.strictEqual(app.canvas, canvas);
  assert.strictEqual(app.W, 390);
  assert.strictEqual(app.H, 844);
  assert.strictEqual(typeof calls.touch.start, 'function');
  assert.strictEqual(typeof calls.touch.move, 'function');
  assert.strictEqual(typeof calls.touch.end, 'function');
  assert.strictEqual(typeof calls.touch.cancel, 'function');
  // 触摸事件能正常分发
  calls.touch.start({ touches: [{ clientX: 10, clientY: 10 }] });
  calls.touch.end({ changedTouches: [{ clientX: 10, clientY: 10 }] });
});

test('平台适配：仅存在 wx 时仍识别为微信小游戏', (t) => {
  clearGlobals();
  const canvas = createMockCanvas();
  global.wx = {
    createCanvas: () => canvas,
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, pixelRatio: 2, statusBarHeight: 20 }),
    getStorageSync: () => '',
    setStorageSync: () => {},
  };
  t.after(clearGlobals);
  assert.strictEqual(platform.getPlatformName(), 'wechat');
  assert.strictEqual(platform.getApi(), global.wx);
  assert.strictEqual(platform.createCanvas(), canvas);
  assert.strictEqual(platform.getWindowInfo().windowWidth, 375);
});
