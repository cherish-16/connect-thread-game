// tests/artwork.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const artwork = require('../game/artwork.js');
const sound = require('../utils/sound.js');

function createFullCtx() {
  const calls = [];
  const grad = { addColorStop() {} };
  const ctx = {
    calls,
    fillStyle: '', strokeStyle: '', lineWidth: 0, lineCap: '', lineJoin: '',
    globalAlpha: 1,
    fillRect() { calls.push('fillRect'); },
    beginPath() { calls.push('beginPath'); },
    moveTo() {}, lineTo() {}, arc() { calls.push('arc'); },
    arcTo() {}, closePath() {},
    quadraticCurveTo() {},
    fill() { calls.push('fill'); },
    stroke() { calls.push('stroke'); },
    save() {}, restore() {},
    createLinearGradient() { return grad; },
    createRadialGradient() { return grad; },
    clearRect() {},
  };
  return ctx;
}

test('artwork: 每个主题都能绘制不报错且产生绘制调用', () => {
  for (let level = 0; level < 8; level++) {
    const ctx = createFullCtx();
    artwork.drawPicture(ctx, 375, 667, level);
    assert.ok(ctx.calls.length > 20, 'level ' + level + ' drew ' + ctx.calls.length);
  }
});

test('artwork: 烟花动画 update/draw 不报错', () => {
  const fw = artwork.createFireworks(375, 667);
  const ctx = createFullCtx();
  fw.update(0);
  fw.draw(ctx);
  fw.update(1500);
  fw.draw(ctx);
  assert.ok(ctx.calls.length > 10);
});

test('sound: 在没有 WebAudio 的环境下静默降级不报错', () => {
  assert.doesNotThrow(() => {
    sound.playConnect(1);
    sound.playConnect(5);
    sound.playUndo();
    sound.playWin();
    sound.playFail();
  });
  assert.ok(sound.noteFreq(1) > 0);
  assert.ok(sound.noteFreq(5) > sound.noteFreq(1));
});
