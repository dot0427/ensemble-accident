// 判定回饋的畫面（src/ui/feedback.js）的測試。執行：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { FACE, FaceState, wordStyle, cornerLayout } from '../src/ui/feedback.js';

const C = { ...CONFIG, faceMinHold: 1, faceIdleAfter: 2.5 };
/** 一個判定事件 */
const g = (grade, time) => ({ grade, time, noteIndex: 0, combo: 0 });

test('開始前是一般臉', () => {
  assert.equal(new FaceState(C).update(null, 0), FACE.NORMAL);
});

test('PERFECT → 開心；MISS → 一般臉', () => {
  assert.equal(new FaceState(C).update(g('perfect', 1), 1), FACE.HAPPY);
  assert.equal(new FaceState(C).update(g('miss', 1), 1), FACE.NORMAL);
});

test('1 秒內又來 BAD：表情不變，1 秒到換成驚訝（不會快速閃爍）', () => {
  const face = new FaceState(C);
  assert.equal(face.update(g('perfect', 1), 1), FACE.HAPPY);
  assert.equal(face.update(g('bad', 1.5), 1.5), FACE.HAPPY);
  assert.equal(face.update(g('bad', 1.5), 2.0), FACE.SURPRISED);
});

test('每 0.83 秒判定、換句時隔 1.5 秒，不會回到一般臉', () => {
  const face = new FaceState(C);
  const grades = [g('perfect', 1), g('good', 1.83), g('perfect', 2.66), g('good', 4.16), g('perfect', 4.99)];
  let last = null;
  for (let k = 60; k <= 5.5 * 60; k++) {
    const t = k / 60;
    for (const e of grades) if (e.time <= t) last = e;
    assert.notEqual(face.update(last, t), FACE.NORMAL, `t=${t}`);
  }
});

test('最後一個判定 2.5 秒後回到一般臉', () => {
  const face = new FaceState(C);
  const last = g('perfect', 10);
  assert.equal(face.update(last, 10), FACE.HAPPY);
  assert.equal(face.update(last, 12.4), FACE.HAPPY);
  assert.equal(face.update(last, 12.6), FACE.NORMAL);
});

test('reset 回到一般臉，而且可以馬上換', () => {
  const face = new FaceState(C);
  face.update(g('perfect', 1), 1);
  face.reset();
  assert.equal(face.update(null, 0), FACE.NORMAL);
  assert.equal(face.update(g('bad', 0.1), 0.1), FACE.SURPRISED);
});

// ---------- 判定字的動畫 ----------

const W = { ...CONFIG, feedbackPop: 0.15, feedbackHold: 0.8, feedbackFade: 0.3 };
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('wordStyle：剛出現放大 1.3 倍，0.15 秒縮回 1 倍', () => {
  const grade = g('perfect', 1);
  assert.ok(near(wordStyle(grade, 1, W).scale, 1.3));
  assert.equal(wordStyle(grade, 1, W).alpha, 1);
  assert.ok(near(wordStyle(grade, 1.15, W).scale, 1));
  assert.deepEqual(wordStyle(grade, 1.5, W), { scale: 1, alpha: 1 });
});

test('wordStyle：停 0.8 秒後 0.3 秒淡出，之後不畫；沒有判定也不畫', () => {
  const grade = g('perfect', 1);
  assert.equal(wordStyle(grade, 1.8, W).alpha, 1);
  assert.ok(Math.abs(wordStyle(grade, 1.95, W).alpha - 0.5) < 1e-6);
  assert.equal(wordStyle(grade, 2.11, W), null);
  assert.equal(wordStyle(null, 1, W), null);
});

// ---------- 角落版面 ----------

test('cornerLayout：三行字都在偵測條頂端（12%）以上、表情在偵測條外側（兩種舞台大小）', () => {
  for (const view of [{ width: 1600, height: 900 }, { width: 1000, height: 562.5 }]) {
    [0, 1].forEach(i => {
      const layout = cornerLayout(i, view, CONFIG.characters[i].faces.cells, CONFIG);
      const { rate } = layout.rows;
      assert.ok(rate.y + rate.size <= 0.12 * view.height + 1e-9, `rate ${i}`);
      if (i === 0) assert.ok(layout.faceBox.x + layout.faceBox.width < CONFIG.barX[0] * view.width);
      else assert.ok(layout.faceBox.x > CONFIG.barX[1] * view.width);
      assert.equal(layout.align, i === 0 ? 'left' : 'right');
    });
  }
});
