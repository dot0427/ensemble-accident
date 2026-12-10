// 譜面（src/game/chart.js）的測試。執行：在專案根目錄打 node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TWINKLE, beatsToSeconds, midiToPitch, buildTimedNotes, songDuration } from '../src/game/chart.js';

test('TWINKLE 有 42 個音符，兩個聲部相同', () => {
  assert.equal(TWINKLE.parts[0].length, 42);
  assert.deepEqual(TWINKLE.parts[0], TWINKLE.parts[1]);
  assert.deepEqual(TWINKLE.parts[0][0], { start: 0, length: 0.8, midi: 60 });
  assert.deepEqual(TWINKLE.parts[0][6], { start: 6, length: 1.8, midi: 67 });
  assert.deepEqual(TWINKLE.parts[0][41], { start: 46, length: 1.8, midi: 60 });
});

test('beatsToSeconds：BPM 90 時 3 拍是 2 秒', () => {
  assert.equal(beatsToSeconds(3, 90), 2);
});

test('midiToPitch：範圍兩端是 0 和 1，C4 在 2/13', () => {
  assert.equal(midiToPitch(58), 0);
  assert.equal(midiToPitch(71), 1);
  assert.ok(Math.abs(midiToPitch(60) - 2 / 13) < 1e-9);
});

test('buildTimedNotes：拍換成秒，songDuration 是最後一個音符的結尾', () => {
  const n = buildTimedNotes(TWINKLE.parts[0], 90);
  assert.ok(Math.abs(n[1].start - 2 / 3) < 1e-9);
  assert.ok(Math.abs(n[1].end - (2 / 3 + 0.8 * 2 / 3)) < 1e-9);
  assert.ok(Math.abs(n[1].pitch - midiToPitch(60)) < 1e-9);
  assert.ok(Math.abs(songDuration(n) - 47.8 * 2 / 3) < 1e-9);
});
