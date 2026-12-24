// utils/sound.js
// 音效：用 WebAudioContext 实时合成音调（无需音频文件）；不支持时静默降级。
'use strict';

const platform = require('../minigame/platform.js');

let audioCtx = null;
let audioUnavailable = false;

function getCtx() {
  if (audioCtx || audioUnavailable) return audioCtx;
  try {
    const api = platform.getApi();
    if (api && typeof api.createWebAudioContext === 'function') {
      audioCtx = api.createWebAudioContext();
      if (audioCtx && audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        try { audioCtx.resume(); } catch (e) {}
      }
    } else {
      audioUnavailable = true;
    }
  } catch (e) {
    audioUnavailable = true;
    audioCtx = null;
  }
  return audioCtx;
}

function tone(freq, duration, delay, type, volume) {
  const ctx = getCtx();
  if (!ctx || typeof ctx.createOscillator !== 'function') return;
  try {
    const t0 = (ctx.currentTime || 0) + (delay || 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    const vol = volume == null ? 0.18 : volume;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  } catch (e) {
    // 忽略音频播放异常
  }
}

// 大调音阶上行：连第 n 个格子音高依次升高
const SCALE = [0, 2, 4, 5, 7, 9, 11];

function noteFreq(step) {
  const idx = Math.max(0, (step | 0) - 1);
  const octave = Math.min(3, Math.floor(idx / 7));
  const semi = SCALE[idx % 7];
  return 261.63 * Math.pow(2, octave + semi / 12);
}

function playConnect(step) {
  const f = noteFreq(step);
  tone(f, 0.16, 0, 'sine', 0.2);
  tone(f * 2, 0.1, 0, 'triangle', 0.06);
}

function playUndo() {
  tone(220, 0.1, 0, 'sine', 0.12);
}

function playWin() {
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
  for (let i = 0; i < notes.length; i++) {
    tone(notes[i], 0.34, i * 0.12, 'sine', 0.2);
    tone(notes[i] / 2, 0.34, i * 0.12, 'triangle', 0.08);
  }
}

function playFail() {
  tone(330, 0.2, 0, 'sawtooth', 0.1);
  tone(220, 0.28, 0.14, 'sawtooth', 0.1);
}

function playHint() {
  tone(659.25, 0.12, 0, 'sine', 0.14);
  tone(880, 0.16, 0.1, 'sine', 0.14);
}

module.exports = {
  playConnect,
  playUndo,
  playWin,
  playFail,
  playHint,
  noteFreq,
};
