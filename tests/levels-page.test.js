// tests/levels-page.test.js
// 验证关卡选择页展示全部关卡（含未解锁），并正确处理锁定/解锁关卡点击。
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const LEVEL_CONFIGS = require('../config/levels.js');

function setupPage() {
  let pageDef = null;
  const calls = { navigate: [], toast: [], modal: [] };
  global.Page = (def) => { pageDef = def; };
  global.wx = {
    getStorageSync: () => '',
    setStorageSync: () => {},
    navigateTo: (o) => calls.navigate.push(o.url),
    navigateBack: () => {},
    reLaunch: () => {},
    showToast: (o) => calls.toast.push(o),
    showModal: (o) => calls.modal.push(o),
  };
  const file = path.resolve(__dirname, '../pages/levels/levels.js');
  delete require.cache[file];
  require(file);
  const page = Object.assign({}, pageDef);
  page.data = Object.assign({}, pageDef.data);
  page.setData = (patch) => { Object.assign(page.data, patch); };
  page.onShow();
  return { page, calls };
}

test('关卡选择页：展示全部关卡，包含已解锁与未解锁', () => {
  const { page } = setupPage();
  assert.strictEqual(page.data.levels.length, LEVEL_CONFIGS.length);
  assert.strictEqual(page.data.levels.length, 30);
  // 默认只解锁第 1 关
  assert.strictEqual(page.data.levels[0].unlocked, true);
  for (let i = 1; i < page.data.levels.length; i++) {
    assert.strictEqual(page.data.levels[i].unlocked, false, 'level ' + (i + 1));
  }
  // 每关都带规格、限时
  page.data.levels.forEach((lv, i) => {
    const cfg = LEVEL_CONFIGS[i];
    assert.strictEqual(lv.no, i + 1);
    assert.strictEqual(lv.size, cfg.rows + '×' + cfg.cols);
    assert.strictEqual(lv.k, cfg.k);
    assert.strictEqual(lv.starText, '☆☆☆');
    assert.ok(/^\d{2}:\d{2}$/.test(lv.time), lv.time);
  });
});

test('关卡选择页：点击未解锁关卡不跳转，点击已解锁关卡进入游戏页', () => {
  const { page, calls } = setupPage();
  page.onTapLevel({ currentTarget: { dataset: { index: 5 } } });
  assert.strictEqual(calls.navigate.length, 0);
  assert.strictEqual(calls.toast.length, 1);

  page.onTapLevel({ currentTarget: { dataset: { index: 0 } } });
  assert.deepStrictEqual(calls.navigate, ['/pages/game/game?level=0']);
});
