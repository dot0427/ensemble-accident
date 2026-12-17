// 手勢計算（src/input/gesture.js）的測試。執行：node --test tests/
// MediaPipe 的手是 21 個 landmark（{x, y, z}，0–1 的正規化座標，以原始未翻轉的畫面為準），這裡自己造假的手。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { mirrorX, handPoint, pinchRatio, updatePinch, pitchFromY, assignHands } from '../src/input/gesture.js';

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
