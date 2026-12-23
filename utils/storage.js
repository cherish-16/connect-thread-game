// utils/storage.js
// 本地进度存储（微信 wx.Storage / 抖音 tt.Storage 统一经 platform 调用）；
// 在 Node 测试环境中自动退化为内存实现。
'use strict';

const platform = require('./platform.js');

const KEY_LEVEL = 'ctl_current_level';
const KEY_UNLOCKED = 'ctl_unlocked_level';
const KEY_MODE = 'ctl_input_mode';
const KEY_STAMINA = 'ctl_stamina';
const KEY_STARS = 'ctl_stars';
const KEY_CHALLENGE_BEST = 'ctl_challenge_best';

// 体力规则：上限 30，每 6 分钟恢复 1 点，每天重置为 30，每次挑战消耗 5 点
const MAX_STAMINA = 30;
const STAMINA_REGEN_MS = 6 * 60 * 1000;
const STAMINA_COST = 5;

let memory = {};

function getStorage(key) {
  const api = platform.getApi();
  if (api && typeof api.getStorageSync === 'function') {
    try {
      return api.getStorageSync(key);
    } catch (e) {
      return memory[key];
    }
  }
  return memory[key];
}

function setStorage(key, value) {
  const api = platform.getApi();
  if (api && typeof api.setStorageSync === 'function') {
    try {
      api.setStorageSync(key, value);
      return;
    } catch (e) {
      // fallthrough to memory
    }
  }
  memory[key] = value;
}

function getCurrentLevel() {
  const v = parseInt(getStorage(KEY_LEVEL), 10);
  return isNaN(v) || v < 0 ? 0 : v;
}

function setCurrentLevel(index) {
  setStorage(KEY_LEVEL, index);
}

function getUnlockedLevel() {
  const v = parseInt(getStorage(KEY_UNLOCKED), 10);
  return isNaN(v) || v < 0 ? 0 : v;
}

function unlockLevel(index) {
  if (index > getUnlockedLevel()) setStorage(KEY_UNLOCKED, index);
}

function getMode() {
  const v = getStorage(KEY_MODE);
  return v === 'drag' ? 'drag' : 'click';
}

function setMode(mode) {
  setStorage(KEY_MODE, mode === 'drag' ? 'drag' : 'click');
}

// ---------- 体力 ----------

function dayKey(ts) {
  const d = new Date(ts);
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}

function cloneStamina(st) {
  return { value: st.value, lastRegenAt: st.lastRegenAt, day: st.day };
}

// 读取体力状态，并结算跨天重置与 6 分钟恢复
function loadStamina(now) {
  const t = typeof now === 'number' ? now : Date.now();
  let st = getStorage(KEY_STAMINA);
  if (!st || typeof st !== 'object' || typeof st.value !== 'number') {
    st = { value: MAX_STAMINA, lastRegenAt: t, day: dayKey(t) };
    setStorage(KEY_STAMINA, st);
    return cloneStamina(st);
  }
  st = { value: st.value, lastRegenAt: st.lastRegenAt || t, day: st.day || dayKey(t) };
  let changed = false;
  const today = dayKey(t);

  // 跨天：重置为满体力
  if (st.day !== today) {
    st.day = today;
    st.value = MAX_STAMINA;
    st.lastRegenAt = t;
    changed = true;
  }

  // 未满时按每 6 分钟 1 点恢复
  if (st.value < MAX_STAMINA) {
    const elapsed = t - st.lastRegenAt;
    if (elapsed >= STAMINA_REGEN_MS) {
      const gain = Math.floor(elapsed / STAMINA_REGEN_MS);
      if (st.value + gain >= MAX_STAMINA) {
        st.value = MAX_STAMINA;
        st.lastRegenAt = t;
      } else {
        st.value += gain;
        st.lastRegenAt += gain * STAMINA_REGEN_MS;
      }
      changed = true;
    }
  } else {
    st.value = MAX_STAMINA;
  }

  if (changed) setStorage(KEY_STAMINA, st);
  return cloneStamina(st);
}

function getStamina(now) {
  return loadStamina(now);
}

// 消耗体力：不足时返回 { ok: false }，不扣减
function spendStamina(cost, now) {
  const t = typeof now === 'number' ? now : Date.now();
  const c = typeof cost === 'number' ? cost : STAMINA_COST;
  const st = loadStamina(t);
  if (st.value < c) {
    return { ok: false, value: st.value };
  }
  const wasFull = st.value >= MAX_STAMINA;
  st.value -= c;
  // 从满体力开始消耗时，恢复计时从消耗这一刻开始
  if (wasFull) st.lastRegenAt = t;
  setStorage(KEY_STAMINA, st);
  return { ok: true, value: st.value };
}

// 返还体力：不超过上限
function addStamina(amount, now) {
  const t = typeof now === 'number' ? now : Date.now();
  const st = loadStamina(t);
  if (amount > 0) {
    st.value = Math.min(MAX_STAMINA, st.value + amount);
    if (st.value >= MAX_STAMINA) st.lastRegenAt = t;
    setStorage(KEY_STAMINA, st);
  }
  return st;
}

// 距离下一点体力恢复还需多少毫秒；满体力返回 0
function getRegenRemainMs(now) {
  const t = typeof now === 'number' ? now : Date.now();
  const st = loadStamina(t);
  if (st.value >= MAX_STAMINA) return 0;
  const remain = st.lastRegenAt + STAMINA_REGEN_MS - t;
  return remain > 0 ? remain : 0;
}

// ---------- 星级 ----------

function getStarsMap() {
  const v = getStorage(KEY_STARS);
  return v && typeof v === 'object' ? v : {};
}

function getStars(levelIndex) {
  const v = parseInt(getStarsMap()[levelIndex], 10);
  return isNaN(v) ? 0 : v;
}

// 仅保存历史最好星级
function setStars(levelIndex, stars) {
  const map = getStarsMap();
  const prev = parseInt(map[levelIndex], 10) || 0;
  if (stars > prev) {
    map[levelIndex] = stars;
    setStorage(KEY_STARS, map);
  }
  return Math.max(prev, stars);
}

// 挑战关卡（记忆模式）最佳成绩：星级更高，或同星级用时更短
function getChallengeBest() {
  const v = getStorage(KEY_CHALLENGE_BEST);
  if (!v || typeof v !== 'object') return { stars: 0, elapsedMs: 0 };
  return {
    stars: parseInt(v.stars, 10) || 0,
    elapsedMs: Math.max(0, Number(v.elapsedMs) || 0),
  };
}

function setChallengeBest(result) {
  const stars = parseInt(result && result.stars, 10) || 0;
  const elapsedMs = Math.max(0, Number(result && result.elapsedMs) || 0);
  const prev = getChallengeBest();
  const better = stars > prev.stars ||
    (stars === prev.stars && stars > 0 && elapsedMs < prev.elapsedMs);
  if (better) {
    setStorage(KEY_CHALLENGE_BEST, { stars, elapsedMs });
    return { stars, elapsedMs };
  }
  return prev;
}

module.exports = {
  MAX_STAMINA,
  STAMINA_REGEN_MS,
  STAMINA_COST,
  getCurrentLevel,
  setCurrentLevel,
  getUnlockedLevel,
  unlockLevel,
  getMode,
  setMode,
  loadStamina,
  getStamina,
  spendStamina,
  addStamina,
  getRegenRemainMs,
  getStarsMap,
  getStars,
  setStars,
  getChallengeBest,
  setChallengeBest,
  _resetMemory: function () { memory = {}; },
};
