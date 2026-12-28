// 判定回饋的畫面（src/ui/feedback.js）的測試。執行：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { FACE, FaceState } from '../src/ui/feedback.js';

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
