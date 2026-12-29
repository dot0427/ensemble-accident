// 鍵盤輸入（src/input/keyboard.js）的測試。執行：node --test tests/
// 用 Node 內建的 EventTarget 假裝成瀏覽器的 window，用可以手動前進的假時鐘代替 performance.now()
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { KeyboardInput, P1_KEYS, P2_KEYS } from '../src/input/keyboard.js';

// 測試用的格子：0, 0.1, 0.2, …, 1.0（11 格），比較好算
const GRID = Array.from({ length: 11 }, (_, i) => i / 10);
const OPTS = { pitches: GRID, repeatDelay: 0.18, repeatInterval: 0.05 };

let target, clock, kb;

beforeEach(() => {
  target = new EventTarget();
  clock = 0; // 毫秒
  kb = new KeyboardInput(P1_KEYS, { target, now: () => clock, ...OPTS });
});

// 一般情況下（沒開輸入法）按鍵的 key 對應到哪個實體按鍵 code，測試寫 down('w') 比較好讀
const CODE = { ' ': 'Space', w: 'KeyW', W: 'KeyW', s: 'KeyS', x: 'KeyX' };

/**
 * 送出一個按鍵事件，回傳事件本身（用來檢查有沒有 preventDefault）。
 * code 省略時照 CODE 表；要模擬輸入法時另外指定（例如 key 是 'Process'、code 是 'KeyW'）
 */
function send(type, key, t = target, code = CODE[key]) {
  const e = new Event(type, { cancelable: true });
  Object.defineProperty(e, 'key', { value: key });
  Object.defineProperty(e, 'code', { value: code });
  t.dispatchEvent(e);
  return e;
}
const down = key => send('keydown', key);
const up = key => send('keyup', key);
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('初始音高：最接近中間（0.5）的格子', () => {
  assert.deepEqual(kb.read(), { breath: 0, pitch: 0.5, active: true });
});

test('按住空白鍵吹氣（中等力度 80，不會觸發直笛的尖叫）、放開停止', () => {
  down(' ');
  assert.equal(kb.read().breath, 80);
  up(' ');
  assert.equal(kb.read().breath, 0);
});

test('點一下 w：立刻往上一格，放開後不再動', () => {
  down('w');
  assert.ok(near(kb.read().pitch, 0.6));
  clock += 100;
  up('w');
  clock += 1000;
  assert.ok(near(kb.read().pitch, 0.6));
});

test('按住：0.18 秒前只有一格，之後每 0.05 秒再一格', () => {
  down('w');
  clock = 170;
  assert.ok(near(kb.read().pitch, 0.6));
  clock = 180;
  assert.ok(near(kb.read().pitch, 0.7));
  clock = 229;
  assert.ok(near(kb.read().pitch, 0.7));
  clock = 230;
  assert.ok(near(kb.read().pitch, 0.8));
  clock = 280;
  assert.ok(near(kb.read().pitch, 0.9));
});

test('s 往下；到最上面、最下面就停住', () => {
  down('W'); // 大寫也有效
  clock += 5000;
  assert.equal(kb.read().pitch, 1);
  up('W');
  down('s');
  clock += 5000;
  assert.equal(kb.read().pitch, 0);
});

test('key auto-repeat does not add extra steps', () => {
  down('w');
  clock = 50;
  down('w'); // 作業系統的自動重複
  clock = 100;
  down('w');
  assert.ok(near(kb.read().pitch, 0.6)); // 還沒到 0.18 秒，只有按下時的那一格
});

test('read 呼叫得多或少，結果一樣（不受畫面更新率影響）', () => {
  down('w');
  for (let i = 0; i < 30; i++) { clock += 10; kb.read(); }
  const many = kb.read().pitch;

  const target2 = new EventTarget();
  let clock2 = 0;
  const kb2 = new KeyboardInput(P1_KEYS, { target: target2, now: () => clock2, ...OPTS });
  send('keydown', 'w', target2);
  clock2 = 300;
  assert.ok(near(many, kb2.read().pitch));
});

test('換方向：放開 w 改按 s，立刻往下一格，連發重新計時', () => {
  down('w');            // 0.6
  clock = 100;
  up('w');
  down('s');            // 0.5
  assert.ok(near(kb.read().pitch, 0.5));
  clock = 270;          // 按 s 才 0.17 秒，還沒連發
  assert.ok(near(kb.read().pitch, 0.5));
  clock = 280;          // 0.18 秒 → 連發一格
  assert.ok(near(kb.read().pitch, 0.4));
});

test('上下同時按住就不動', () => {
  down('w');            // 0.6
  down('s');            // 方向變成 0
  clock += 1000;
  assert.ok(near(kb.read().pitch, 0.6));
});

test('blur releases all keys', () => {
  down(' ');
  down('w');            // 0.6
  target.dispatchEvent(new Event('blur'));
  clock += 1000;
  const r = kb.read();
  assert.equal(r.breath, 0);
  assert.ok(near(r.pitch, 0.6));
});

test('對應的按鍵會 preventDefault，其他按鍵不會', () => {
  assert.equal(down(' ').defaultPrevented, true);
  assert.equal(down('x').defaultPrevented, false);
});

test('中文輸入法開著（key 變成 Process）：W 和空白鍵照樣有效', () => {
  // Windows 的注音輸入法在中文模式時，字母鍵和空白鍵的 key 會回報 'Process'，但 code 還是實體按鍵
  send('keydown', 'Process', target, 'KeyW');
  assert.ok(near(kb.read().pitch, 0.6));
  send('keydown', 'Process', target, 'Space');
  assert.equal(kb.read().breath, 80);
  send('keyup', ' ', target, 'Space');
  assert.equal(kb.read().breath, 0);
});

test('2P：方向鍵調音高，主鍵盤和數字鍵盤的 Enter 都能吹氣', () => {
  const t2 = new EventTarget();
  const kb2 = new KeyboardInput(P2_KEYS, { target: t2, now: () => clock, ...OPTS });
  send('keydown', 'ArrowUp', t2, 'ArrowUp');
  assert.ok(near(kb2.read().pitch, 0.6));
  send('keydown', 'Enter', t2, 'Enter');
  assert.equal(kb2.read().breath, 80);
  send('keyup', 'Enter', t2, 'Enter');
  send('keydown', 'Enter', t2, 'NumpadEnter');
  assert.equal(kb2.read().breath, 80);
});
