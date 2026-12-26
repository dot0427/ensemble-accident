// 連續曲線（src/game/track.js）的測試。執行：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { buildTrack, sampleTrack, trackDuration } from '../src/game/track.js';

const config = { ...CONFIG, chartRestGap: 0.3 };
const A = { start: 0, end: 1, pitch: 0.2 };
const joined = [A, { start: 1.17, end: 2, pitch: 0.6 }];   // 空隙 0.17 秒 → 滑音
const split = [A, { start: 1.5, end: 2, pitch: 0.6 }];     // 空隙 0.5 秒 → 休止
const near = (a, b) => Math.abs(a - b) < 1e-9;
const build = notes => buildTrack(notes, config);

test('空隙 ≤ chartRestGap 接成同一個片段', () => {
  const { segments } = build(joined);
  assert.equal(segments.length, 1);
  assert.equal(segments[0].start, 0);
  assert.equal(segments[0].end, 2);
  assert.equal(segments[0].notes.length, 2);
});

test('空隙剛好等於 chartRestGap 也接在一起（浮點誤差）', () => {
  // 1.3 − 1 在浮點數是 0.30000000000000004，不能因此斷開
  const { segments } = build([{ start: 0, end: 1, pitch: 0.2 }, { start: 1.3, end: 2, pitch: 0.2 }]);
  assert.equal(segments.length, 1);
});

test('空隙 > chartRestGap 斷成兩個片段', () => {
  const { segments } = build(split);
  assert.equal(segments.length, 2);
  assert.equal(segments[1].start, 1.5);
});

test('音的中間取樣 ＝ 音高', () => {
  const track = build(joined);
  assert.equal(sampleTrack(track, 0.5), 0.2);
  assert.equal(sampleTrack(track, 1.5), 0.6);
});

test('滑音區起點是前一個音、正中間是平均、終點是後一個音', () => {
  const track = build(joined);
  assert.ok(near(sampleTrack(track, 1), 0.2));
  assert.ok(near(sampleTrack(track, 1.085), 0.4));
  assert.ok(near(sampleTrack(track, 1.17), 0.6));
});

test('滑音是 S 形：前四分之一還很接近前一個音', () => {
  // 直線的話在四分之一處是 0.2 + 0.4 × 0.25 = 0.3；smoothstep 在 u = 0.25 只有 0.15625
  const v = sampleTrack(build(joined), 1 + 0.17 * 0.25);
  assert.ok(v < 0.2 + 0.4 * 0.25, `取樣值 ${v}`);
  assert.ok(near(v, 0.2 + 0.4 * 0.15625));
});

test('同音相鄰的滑音區是平的', () => {
  const track = build([{ start: 0, end: 1, pitch: 0.3 }, { start: 1.2, end: 2, pitch: 0.3 }]);
  assert.equal(sampleTrack(track, 1.1), 0.3);
});

test('休止中、第一個音之前、最後一個音之後都是 null', () => {
  const track = build(split);
  assert.equal(sampleTrack(track, 1.25), null);
  assert.equal(sampleTrack(track, -0.1), null);
  assert.equal(sampleTrack(track, 2), null); // 結尾不算
  assert.equal(sampleTrack(track, 5), null);
});

test('trackDuration 是最後一個片段的結尾', () => {
  assert.equal(trackDuration(build(split)), 2);
});

test('沒有音符 → 沒有片段、長度 0、取樣 null', () => {
  const track = build([]);
  assert.deepEqual(track.segments, []);
  assert.equal(trackDuration(track), 0);
  assert.equal(sampleTrack(track, 0), null);
});
