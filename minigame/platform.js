// minigame/platform.js
// 跨平台 API 适配：优先抖音小游戏 tt，其次微信小游戏 wx。
'use strict';

function getApi() {
  if (typeof tt !== 'undefined' && tt) return tt;
  if (typeof wx !== 'undefined' && wx) return wx;
  return null;
}

module.exports = { getApi };
