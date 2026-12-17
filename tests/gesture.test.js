// 手勢計算（src/input/gesture.js）的測試。執行：node --test tests/
// MediaPipe 的手是 21 個 landmark（{x, y, z}，0–1 的正規化座標，以原始未翻轉的畫面為準），這裡自己造假的手。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { mirrorX, handPoint, pinchRatio, updatePinch, pitchFromY, assignHands, OneEuroFilter, GestureInput } from '../src/input/gesture.js';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

/** 造一隻手：指定手腕(0)、中指根部(9)、拇指尖(4)、食指尖(8)，其他點放中間 */
function makeHand({ wrist, middleBase, thumb, index } = {}) {
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  if (wrist) lm[0] = { ...wrist, z: 0 };
  if (thumb) lm[4] = { ...thumb, z: 0 };
  if (index) lm[8] = { ...index, z: 0 };
  if (middleBase) lm[9] = { ...middleBase, z: 0 };
  return lm;
}

test('mirrorX：原始 0.2 翻轉後是 0.8', () => {
  assert.ok(near(mirrorX(0.2), 0.8));
});

test('handPoint：拇指尖和食指尖的中點，x 鏡像', () => {
  const lm = makeHand({ thumb: { x: 0.1, y: 0.4 }, index: { x: 0.3, y: 0.6 } });
  const p = handPoint(lm);
  assert.ok(near(p.x, 0.8));
  assert.ok(near(p.y, 0.5));
});

test('pinchRatio：指尖距離 ÷ 手掌大小', () => {
  // 手掌（0→9）直向 0.2，指尖橫向差 0.05；aspect 1 → 0.25
  const lm = makeHand({ wrist: { x: 0.5, y: 0.7 }, middleBase: { x: 0.5, y: 0.5 }, thumb: { x: 0.5, y: 0.4 }, index: { x: 0.55, y: 0.4 } });
  assert.ok(near(pinchRatio(lm, 1), 0.25));
});

test('pinchRatio：同一隻手在 16:9 和 4:3 換成像素後比例一致', () => {
  // 同一個實際形狀：橫向的正規化距離要依 aspect 縮放
  const hand = aspect => makeHand({
    wrist: { x: 0.5, y: 0.7 }, middleBase: { x: 0.5, y: 0.5 },
    thumb: { x: 0.5, y: 0.4 }, index: { x: 0.5 + 0.05 / aspect, y: 0.4 },
  });
  assert.ok(near(pinchRatio(hand(16 / 9), 16 / 9), pinchRatio(hand(4 / 3), 4 / 3)));
});

test('updatePinch：遲滯（0.3 捏住、0.45 放開，中間維持）', () => {
  assert.equal(updatePinch(false, 0.2, CONFIG), true);
  assert.equal(updatePinch(false, 0.4, CONFIG), false);
  assert.equal(updatePinch(true, 0.4, CONFIG), true);
  assert.equal(updatePinch(true, 0.5, CONFIG), false);
});

test('pitchFromY：0.2 → 1、0.8 → 0、0.5 → 0.5、超出範圍限制在 0–1', () => {
  assert.ok(near(pitchFromY(0.2, CONFIG), 1));
  assert.ok(near(pitchFromY(0.8, CONFIG), 0));
  assert.ok(near(pitchFromY(0.5, CONFIG), 0.5));
  assert.equal(pitchFromY(0.05, CONFIG), 1);
  assert.equal(pitchFromY(0.95, CONFIG), 0);
});

test('assignHands：兩區各一隻手 → 各自歸屬（x 已鏡像）', () => {
  const a = { x: 0.3, y: 0.5, ratio: 0.8 };
  const b = { x: 0.8, y: 0.5, ratio: 0.8 };
  const [p1, p2] = assignHands([b, a], [false, false], CONFIG);
  assert.equal(p1, a);
  assert.equal(p2, b);
});

test('assignHands：同一區兩隻手 → 選捏住的', () => {
  const high = { x: 0.2, y: 0.3, ratio: 0.8 };
  const pinch = { x: 0.3, y: 0.6, ratio: 0.1 };
  assert.equal(assignHands([high, pinch], [false, false], CONFIG)[0], pinch);
});

test('assignHands：同一區兩隻手都沒捏 → 選位置高的（y 小）', () => {
  const low = { x: 0.2, y: 0.7, ratio: 0.8 };
  const high = { x: 0.3, y: 0.3, ratio: 0.8 };
  assert.equal(assignHands([low, high], [false, false], CONFIG)[0], high);
});

test('assignHands：上一刻在捏，比例 0.4 仍算捏住（用遲滯判斷）', () => {
  const holding = { x: 0.3, y: 0.7, ratio: 0.4 };
  const high = { x: 0.2, y: 0.3, ratio: 0.8 };
  assert.equal(assignHands([high, holding], [true, false], CONFIG)[0], holding);
});

test('assignHands：boundary 改 0.6，x=0.55 的手變成 1P', () => {
  const h = { x: 0.55, y: 0.5, ratio: 0.8 };
  assert.deepEqual(assignHands([h], [false, false], { ...CONFIG, gestureBoundary: 0.6 }), [h, null]);
  assert.deepEqual(assignHands([h], [false, false], CONFIG), [null, h]);
});

test('assignHands：沒有手 → [null, null]', () => {
  assert.deepEqual(assignHands([], [false, false], CONFIG), [null, null]);
});

// ---------- 平滑（One Euro filter） ----------

const stdDev = xs => {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
};

test('OneEuroFilter：靜止加雜訊，輸出抖動小於輸入的 40%', () => {
  const f = new OneEuroFilter(CONFIG.gestureFilter);
  const out = [];
  for (let i = 0; i < 60; i++) {
    const o = f.filter(0.5 + (i % 2 ? 0.01 : -0.01), i / 30); // 每秒 30 次，±0.01 的雜訊
    if (i >= 30) out.push(o);
  }
  assert.ok(stdDev(out) < 0.4 * 0.01);
});

test('OneEuroFilter：0.2 → 0.8 的階梯，0.2 秒內追到 0.06 以內', () => {
  const f = new OneEuroFilter(CONFIG.gestureFilter);
  let reached = Infinity;
  for (let i = 0; i < 90; i++) {
    const t = i / 30;
    const o = f.filter(t < 1 ? 0.2 : 0.8, t);
    if (t >= 1 && Math.abs(o - 0.8) < 0.06) reached = Math.min(reached, t - 1);
  }
  assert.ok(reached <= 0.2);
});

test('OneEuroFilter：reset 後第一個值原樣輸出', () => {
  const f = new OneEuroFilter(CONFIG.gestureFilter);
  f.filter(0.2, 0);
  f.filter(0.2, 0.033);
  f.reset();
  assert.equal(f.filter(0.9, 0.066), 0.9);
});

// ---------- 每位玩家的手勢輸入 ----------

const PINCH = 0.1; // 捏住的比例
const OPEN = 0.8;  // 放開的比例

function makeInput() {
  const t = { clock: 0 }; // 毫秒
  const g = new GestureInput({ config: CONFIG, now: () => t.clock });
  return { g, t };
}

test('GestureInput：還沒偵測 → pitch 0.5、active false、waiting', () => {
  const { g } = makeInput();
  assert.deepEqual(g.read(), { breath: 0, pitch: 0.5, active: false });
  assert.equal(g.status, 'waiting');
});

test('GestureInput：捏住時跟著手（y=0.2 → pitch 1）', () => {
  const { g } = makeInput();
  g.update({ x: 0.3, y: 0.2, ratio: PINCH }, 0);
  const r = g.read();
  assert.ok(near(r.pitch, 1));
  assert.equal(r.active, true);
  assert.equal(g.status, 'pinch');
});

test('GestureInput：放開後停住，仍 active', () => {
  const { g, t } = makeInput();
  g.update({ x: 0.3, y: 0.5, ratio: PINCH }, 0);
  assert.ok(near(g.read().pitch, 0.5));
  t.clock = 100;
  g.update({ x: 0.3, y: 0.2, ratio: OPEN }, 100);
  const r = g.read();
  assert.ok(near(r.pitch, 0.5));
  assert.equal(r.active, true);
  assert.equal(g.status, 'open');
});

test('GestureInput：重新捏住時從當下的位置起算，不從舊值滑過去', () => {
  const { g, t } = makeInput();
  g.update({ x: 0.3, y: 0.8, ratio: PINCH }, 0);   // pitch 0
  t.clock = 33;
  g.update({ x: 0.3, y: 0.8, ratio: OPEN }, 33);   // 放開
  t.clock = 66;
  g.update({ x: 0.3, y: 0.2, ratio: PINCH }, 66);  // 在最高處重新捏住
  assert.ok(near(g.read().pitch, 1));
});

test('GestureInput：找不到手 0.29 秒仍 active，0.31 秒變 false 並顯示 lost', () => {
  const { g, t } = makeInput();
  g.update({ x: 0.3, y: 0.5, ratio: PINCH }, 0);
  t.clock = 290;
  g.update(null, 290);
  assert.equal(g.read().active, true);
  t.clock = 310;
  g.update(null, 310);
  assert.equal(g.read().active, false);
  assert.equal(g.status, 'lost');
  assert.equal(g.pinching, false);
});

test('GestureInput：偵測迴圈停了（之後沒有任何 update），read() 也會變 active false', () => {
  const { g, t } = makeInput();
  g.update({ x: 0.3, y: 0.5, ratio: PINCH }, 0);
  t.clock = 400;
  assert.equal(g.read().active, false);
});

test('GestureInput：pinching 給 assignHands 用', () => {
  const { g, t } = makeInput();
  g.update({ x: 0.3, y: 0.5, ratio: PINCH }, 0);
  assert.equal(g.pinching, true);
  t.clock = 33;
  g.update({ x: 0.3, y: 0.5, ratio: OPEN }, 33);
  assert.equal(g.pinching, false);
});

test('GestureInput：hand 記住最近選中的手（給預覽畫點）', () => {
  const { g } = makeInput();
  const h = { x: 0.3, y: 0.5, ratio: PINCH };
  g.update(h, 0);
  assert.equal(g.hand, h);
});
