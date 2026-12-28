// 譜面（src/game/chart.js）的測試。執行：在專案根目錄打 node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { buildTrack } from '../src/game/track.js';
import { TWINKLE, beatsToSeconds, midiToPitch, buildTimedNotes, songDuration, semitonePitches, partPitches } from '../src/game/chart.js';

test('TWINKLE 有 42 個音符、72 BPM，兩個聲部相同', () => {
  assert.equal(TWINKLE.bpm, 72);
  assert.equal(TWINKLE.parts[0].length, 42);
  assert.deepEqual(TWINKLE.parts[0], TWINKLE.parts[1]);
  assert.deepEqual(TWINKLE.parts[0][0], { start: 0, length: 0.8, midi: 60 });
  assert.deepEqual(TWINKLE.parts[0][6], { start: 6, length: 1, midi: 67 });
  assert.deepEqual(TWINKLE.parts[0][41], { start: 46, length: 1, midi: 60 });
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
  assert.ok(Math.abs(songDuration(n) - 47 * 2 / 3) < 1e-9);
});

test('semitonePitches：範圍內每個半音一格，共 14 格（MIDI 58–71）', () => {
  const p = semitonePitches();
  assert.equal(p.length, 14);
  assert.equal(p[0], 0);
  assert.equal(p[13], 1);
  assert.equal(p[2], midiToPitch(60)); // 和音符用同一個公式算，才會「剛好相等」
});

test('partPitches：這個聲部用到的音高，由低到高、不重複', () => {
  const p = partPitches(TWINKLE.parts[0]);
  assert.deepEqual(p, [60, 62, 64, 65, 67, 69].map(m => midiToPitch(m)));
});

test('小星星變成 6 個片段（每句一個）', () => {
  const track = buildTrack(buildTimedNotes(TWINKLE.parts[0], TWINKLE.bpm), CONFIG);
  assert.equal(track.segments.length, 6);
});

test('預備時間剛好是伴奏的一小節（4 拍）：預備拍打完，第一個音剛好到偵測條', () => {
  // 換歌或改 BPM 時，config.js 的 leadIn 和伴奏音檔都要一起改
  assert.ok(Math.abs(CONFIG.leadIn - beatsToSeconds(4, TWINKLE.bpm)) < 1e-9);
});
