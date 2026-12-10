// 鍵盤輸入（src/input/keyboard.js）的測試。執行：node --test tests/
// 用 Node 內建的 EventTarget 假裝成瀏覽器的 window，用可以手動前進的假時鐘代替 performance.now()
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { KeyboardInput, P1_KEYS } from '../src/input/keyboard.js';

let target, clock, kb;

beforeEach(() => {
  target = new EventTarget();
  clock = 0; // 毫秒
  kb = new KeyboardInput(P1_KEYS, { target, now: () => clock, speed: 3 });
});

/** 送出一個按鍵事件，回傳事件本身（用來檢查有沒有 preventDefault） */
function send(type, key) {
  const e = new Event(type, { cancelable: true });
  Object.defineProperty(e, 'key', { value: key });
  target.dispatchEvent(e);
  return e;
}
const down = key => send('keydown', key);
const up = key => send('keyup', key);
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('初始狀態', () => {
  assert.deepEqual(kb.read(), { breath: 0, pitch: 0.5, active: true });
});

test('按住空白鍵吹氣、放開停止', () => {
  down(' ');
  assert.equal(kb.read().breath, 100);
  up(' ');
  assert.equal(kb.read().breath, 0);
});

test('按住 w 0.1 秒音高 +0.3', () => {
  down('w');
  clock += 100;
  assert.ok(near(kb.read().pitch, 0.8));
});

test('放開之後音高停住', () => {
  down('w');
  clock += 100;
  up('w');
  clock += 500;
  assert.ok(near(kb.read().pitch, 0.8));
});

test('大寫 W 也有效、s 往下、限制在 0–1', () => {
  down('W');
  clock += 1000;
  assert.equal(kb.read().pitch, 1);
  up('W');
  down('s');
  clock += 1000;
  assert.equal(kb.read().pitch, 0);
});

test('key auto-repeat does not change speed', () => {
  down('w');
  clock += 50;
  down('w'); // 作業系統的自動重複
  clock += 50;
  down('w');
  assert.ok(near(kb.read().pitch, 0.8));
});

test('blur releases all keys', () => {
  down(' ');
  down('w');
  target.dispatchEvent(new Event('blur'));
  clock += 100;
  const r = kb.read();
  assert.equal(r.breath, 0);
  assert.ok(near(r.pitch, 0.5));
});

test('對應的按鍵會 preventDefault，其他按鍵不會', () => {
  assert.equal(down(' ').defaultPrevented, true);
  assert.equal(down('x').defaultPrevented, false);
});
