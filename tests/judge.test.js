// 判定（src/game/judge.js）的測試。執行：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { TWINKLE, buildTimedNotes, songDuration } from '../src/game/chart.js';
import {
  STATE, findCurrentNote, classify, judgeFrame, addLitInterval, hitRate,
} from '../src/game/judge.js';

const C = { ...CONFIG };
const note = { start: 1, end: 2, pitch: 0.5 };
const blowOn = { breath: 100, pitch: 0.5, active: true };

test('classify 四種狀態', () => {
  assert.equal(classify(blowOn, note, C), STATE.HIT);
  assert.equal(classify(blowOn, null, C), STATE.WRONG_TIMING);                      // 有吹、沒音符
  assert.equal(classify({ ...blowOn, pitch: 0.57 }, note, C), STATE.WRONG_TIMING);  // 有吹、音高偏掉
  assert.equal(classify({ ...blowOn, breath: 0 }, note, C), STATE.MISS);
  assert.equal(classify({ ...blowOn, breath: 0, pitch: 0.9 }, note, C), STATE.MISS); // 漏吹不管音高
  assert.equal(classify({ ...blowOn, breath: 0 }, null, C), STATE.IDLE);
});

test('門檻剛好 50 算吹氣；active=false 當作沒吹', () => {
  assert.equal(classify({ ...blowOn, breath: 50 }, note, C), STATE.HIT);
  assert.equal(classify({ ...blowOn, breath: 49 }, note, C), STATE.MISS);
  assert.equal(classify({ ...blowOn, active: false }, note, C), STATE.MISS);
});

test('findCurrentNote：開頭算、結尾不算', () => {
  const notes = [note, { start: 2, end: 3, pitch: 0.9 }];
  assert.equal(findCurrentNote(notes, 0.5), -1);
  assert.equal(findCurrentNote(notes, 1), 0);
  assert.equal(findCurrentNote(notes, 2), 1);
  assert.equal(findCurrentNote(notes, 3), -1);
});

test('judgeFrame 跨過音符開頭只算音符內', () => {
  const r = judgeFrame([note], blowOn, 0.9, 1.1, C);
  assert.equal(r.state, STATE.HIT);
  assert.deepEqual(r.lit, [{ noteIndex: 0, from: 1, to: 1.1 }]);
});

test('judgeFrame 跨過音符結尾只算到結尾', () => {
  const r = judgeFrame([note], blowOn, 1.95, 2.05, C);
  assert.equal(r.lit.length, 1);
  assert.ok(Math.abs(r.lit[0].from - 1.95) < 1e-9);
  assert.ok(Math.abs(r.lit[0].to - 2) < 1e-9);
});

test('judgeFrame 兩個音符只算音高對到的那個', () => {
  const notes = [note, { start: 2, end: 3, pitch: 0.9 }];
  const r = judgeFrame(notes, blowOn, 1.9, 2.1, C);
  assert.deepEqual(r.lit.map(x => x.noteIndex), [0]);
});

test('judgeFrame 沒吹氣就不亮', () => {
  assert.deepEqual(judgeFrame([note], { ...blowOn, breath: 0 }, 1.1, 1.2, C).lit, []);
});

test('addLitInterval 相接合併、分開保留、回傳新陣列', () => {
  const orig = [[1, 1.1]];
  assert.deepEqual(addLitInterval(orig, 1.1, 1.2), [[1, 1.2]]);
  assert.deepEqual(addLitInterval(orig, 1.3, 1.4), [[1, 1.1], [1.3, 1.4]]);
  assert.deepEqual(orig, [[1, 1.1]]); // 原本的陣列沒被改
});

test('hitRate：亮的總秒數 ÷ 音符總秒數', () => {
  const notes = [{ start: 0, end: 1 }, { start: 2, end: 3 }];
  assert.equal(hitRate(notes, [[[0, 0.5]], []]), 0.25);
});

/** 模擬一個「完美玩家」用固定 FPS 玩完整首歌，回傳命中率 */
function simulatePerfect(fps) {
  const notes = buildTimedNotes(TWINKLE.parts[0], TWINKLE.bpm);
  const end = songDuration(notes);
  const lit = notes.map(() => []);
  let pitch = notes[0].pitch;
  const dt = 1 / fps;
  for (let frame = 1; frame * dt <= end + dt; frame++) {
    const tPrev = (frame - 1) * dt;
    const t = frame * dt;
    const i = findCurrentNote(notes, t);
    if (i >= 0) pitch = notes[i].pitch; // 完美玩家：音高永遠對準「這一刻」的音符
    const r = judgeFrame(notes, { breath: 100, pitch, active: true }, tPrev, t, C);
    for (const { noteIndex, from, to } of r.lit) lit[noteIndex] = addLitInterval(lit[noteIndex], from, to);
  }
  return hitRate(notes, lit);
}

test('60 Hz 和 144 Hz 命中率差距在 1% 內', () => {
  const r60 = simulatePerfect(60);
  const r144 = simulatePerfect(144);
  assert.ok(r60 > 0.97, `60 Hz 命中率 ${r60}`);
  assert.ok(r144 > 0.97, `144 Hz 命中率 ${r144}`);
  assert.ok(Math.abs(r60 - r144) < 0.01, `差距 ${Math.abs(r60 - r144)}`);
});
