// 鍵盤輸入（src/input/keyboard.js）的測試。執行：node --test tests/
// 用 Node 內建的 EventTarget 假裝成瀏覽器的 window，用可以手動前進的假時鐘代替 performance.now()
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { KeyboardInput, P1_KEYS, pitchTravel } from '../src/input/keyboard.js';

let target, clock, kb;

beforeEach(() => {
  target = new EventTarget();
  clock = 0; // 毫秒
  // 加速設定：剛按下每秒 1，0.3 秒內線性加速到每秒 3
  kb = new KeyboardInput(P1_KEYS, { target, now: () => clock, minSpeed: 1, maxSpeed: 3, accelTime: 0.3 });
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

// 按住 h 秒移動的距離：加速期間是 1·h + 2·h²/(2·0.3)，之後每秒 3
test('pitchTravel：加速期間與之後的移動距離', () => {
  assert.ok(near(pitchTravel(0.1, 1, 3, 0.3), 0.1 + 0.01 / 0.3));
  assert.ok(near(pitchTravel(0.3, 1, 3, 0.3), 0.6));
  assert.ok(near(pitchTravel(0.4, 1, 3, 0.3), 0.9));
});

test('按住 w 0.1 秒：還在加速，移動 0.1333', () => {
  down('w');
  clock += 100;
  assert.ok(near(kb.read().pitch, 0.5 + pitchTravel(0.1, 1, 3, 0.3)));
});

test('輕點 50 毫秒只移動一點點（小於音高容許範圍）', () => {
  down('w');
  clock += 50;
  up('w');
  const moved = kb.read().pitch - 0.5;
  assert.ok(near(moved, pitchTravel(0.05, 1, 3, 0.3)));
  assert.ok(moved < 0.06);
});

test('read 呼叫得多或少，結果一樣（不受畫面更新率影響）', () => {
  down('w');
  for (let i = 0; i < 20; i++) { clock += 10; kb.read(); }
  const many = kb.read().pitch;
  // 另一個鍵盤只在最後讀一次
  const target2 = new EventTarget();
  let clock2 = 0;
  const kb2 = new KeyboardInput(P1_KEYS, { target: target2, now: () => clock2, minSpeed: 1, maxSpeed: 3, accelTime: 0.3 });
  const e = new Event('keydown', { cancelable: true });
  Object.defineProperty(e, 'key', { value: 'w' });
  target2.dispatchEvent(e);
  clock2 = 200;
  assert.ok(near(many, kb2.read().pitch));
});

test('換方向時從慢速重新開始', () => {
  down('w');
  clock += 400;   // 已經到最高速
  up('w');
  const before = kb.read().pitch;
  down('s');
  clock += 50;
  assert.ok(near(before - kb.read().pitch, pitchTravel(0.05, 1, 3, 0.3)));
});

test('放開之後音高停住', () => {
  down('w');
  clock += 100;
  up('w');
  clock += 500;
  assert.ok(near(kb.read().pitch, 0.5 + pitchTravel(0.1, 1, 3, 0.3)));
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
  down('w'); // 作業系統的自動重複：不能讓加速重新開始，也不能變快
  clock += 50;
  down('w');
  assert.ok(near(kb.read().pitch, 0.5 + pitchTravel(0.1, 1, 3, 0.3)));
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
