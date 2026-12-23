// utils/platform.js
// 跨平台适配层：同一份小游戏代码同时运行在微信小游戏（wx.*）与抖音小游戏（tt.*）。
// 运行时自动识别：存在 tt 时优先使用 tt（抖音），否则使用 wx（微信），都没有时安全降级。
'use strict';

function getApi() {
  if (typeof tt !== 'undefined' && tt && typeof tt.createCanvas === 'function') return tt;
  if (typeof wx !== 'undefined' && wx) return wx;
  return null;
}

function getPlatformName() {
  const api = getApi();
  if (!api) return 'none';
  if (typeof tt !== 'undefined' && api === tt) return 'douyin';
  return 'wechat';
}

function createCanvas() {
  const api = getApi();
  try {
    return api && typeof api.createCanvas === 'function' ? api.createCanvas() : null;
  } catch (e) {
    return null;
  }
}

function getWindowInfo() {
  const api = getApi();
  if (!api) return null;
  try {
    if (typeof api.getWindowInfo === 'function') {
      const info = api.getWindowInfo();
      if (info && info.windowWidth) return info;
    }
  } catch (e) {}
  try {
    if (typeof api.getSystemInfoSync === 'function') return api.getSystemInfoSync();
  } catch (e) {}
  return null;
}

function bindTouch(name, cb) {
  const api = getApi();
  if (!api || typeof api[name] !== 'function') return false;
  try {
    api[name](cb);
    return true;
  } catch (e) {
    return false;
  }
}

function onTouchStart(cb) { return bindTouch('onTouchStart', cb); }
function onTouchMove(cb) { return bindTouch('onTouchMove', cb); }
function onTouchEnd(cb) { return bindTouch('onTouchEnd', cb); }
function onTouchCancel(cb) { return bindTouch('onTouchCancel', cb); }

function showModal(opts) {
  const api = getApi();
  if (!api || typeof api.showModal !== 'function') return false;
  try {
    api.showModal(opts);
    return true;
  } catch (e) {
    return false;
  }
}

function showToast(opts) {
  const api = getApi();
  if (!api || typeof api.showToast !== 'function') return false;
  try {
    api.showToast(opts);
    return true;
  } catch (e) {
    return false;
  }
}

function createWebAudioContext() {
  const api = getApi();
  if (!api || typeof api.createWebAudioContext !== 'function') return null;
  try {
    return api.createWebAudioContext();
  } catch (e) {
    return null;
  }
}

module.exports = {
  getApi,
  getPlatformName,
  createCanvas,
  getWindowInfo,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
  showModal,
  showToast,
  createWebAudioContext,
};
