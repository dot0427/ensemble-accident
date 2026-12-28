// 麥克風設定畫面（src/ui/micSetupScreen.js）的測試。執行：node --test tests/
// 畫面本身只能在瀏覽器驗證；這裡只測「重複打開不會留下舊的設定流程（和它開的麥克風）」。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MicSetupScreen } from '../src/ui/micSetupScreen.js';

/** 假的設定畫面元素：querySelector 回傳有 addEventListener 的假元素；click(選擇器) 模擬按下按鈕 */
function fakeRoot() {
  const els = {};
  return {
    hidden: true,
    querySelector(sel) {
      return (els[sel] ??= {
        listeners: [],
        addEventListener(type, fn) { if (type === 'click') this.listeners.push(fn); },
        textContent: '', disabled: false, hidden: false, replaceChildren() {},
      });
    },
    click(sel) {
      for (const fn of this.querySelector(sel).listeners) fn();
    },
  };
}

/** 瀏覽器環境的假物件（AudioContext、requestAnimationFrame、document） */
function fakeBrowser() {
  globalThis.AudioContext ??= class { constructor() { this.state = 'suspended'; } resume() {} };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.document ??= { activeElement: null };
}

test('設定畫面打開兩次：第一次的設定流程被關掉（它開的麥克風不會一直開著）', () => {
  globalThis.AudioContext ??= class { constructor() { this.state = 'suspended'; } resume() {} };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.document ??= { activeElement: null };
  const flows = [];
  const createFlow = () => {
    const flow = { closed: false, begin() {}, close() { this.closed = true; } };
    flows.push(flow);
    return flow;
  };
  const screen = new MicSetupScreen({ root: fakeRoot(), onDone() {}, onCancel() {}, createFlow });
  screen.open();
  screen.open();
  assert.equal(flows.length, 2);
  assert.equal(flows[0].closed, true);
  assert.equal(flows[1].closed, false);
});

test('播放測試聲按鈕會呼叫 onSoundTest', () => {
  fakeBrowser();
  const root = fakeRoot();
  let calls = 0;
  new MicSetupScreen({ root, onDone() {}, onCancel() {}, onSoundTest: () => calls++ });
  root.click('#btnSoundTest');
  assert.equal(calls, 1);
});

test('沒有傳 onSoundTest 時按下也不出錯', () => {
  fakeBrowser();
  const root = fakeRoot();
  new MicSetupScreen({ root, onDone() {}, onCancel() {} });
  assert.doesNotThrow(() => root.click('#btnSoundTest'));
});
