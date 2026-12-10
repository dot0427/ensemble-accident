// 畫面座標換算（src/ui/render.js）的測試。執行：node --test tests/
// drawFrame 本身要在瀏覽器裡看，這裡只測純計算的部分。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { timeToX, pitchToY } from '../src/ui/render.js';

test('timeToX：1P 從左邊緣進來，抵達偵測條（30%）的時刻就是音符時間', () => {
  assert.equal(timeToX(12, 10, 0, 1000, CONFIG), 0);   // 還有 2 秒（leadIn）才到 → 左邊緣
  assert.equal(timeToX(10, 10, 0, 1000, CONFIG), 300); // 正在偵測條
});

test('timeToX：2P 從右邊緣進來，偵測條在 70%', () => {
  assert.equal(timeToX(12, 10, 1, 1000, CONFIG), 1000);
  assert.equal(timeToX(10, 10, 1, 1000, CONFIG), 700);
});

test('pitchToY：高音在上（20%），低音在下（80%）', () => {
  assert.equal(pitchToY(1, 1000), 200);
  assert.equal(pitchToY(0, 1000), 800);
  assert.equal(pitchToY(0.5, 1000), 500);
});
