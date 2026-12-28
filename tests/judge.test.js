// 判定（src/game/judge.js）的測試。執行：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { TWINKLE, buildTimedNotes } from '../src/game/chart.js';
import { buildTrack, sampleTrack } from '../src/game/track.js';
import {
  STATE, classify, judgeFrame, addLitInterval, hitRate,
} from '../src/game/judge.js';

// 測試自己寫死容許誤差和休止門檻，之後調 config.js 不會讓這些測試壞掉
const C = { ...CONFIG, pitchTolerance: 0.1, chartRestGap: 0.3 };
const blowOn = { breath: 100, pitch: 0.5, active: true };
const near = (a, b) => Math.abs(a - b) < 1e-9;
// 一個片段 [0, 2)：0.2 的音、1–1.2 秒滑音、0.6 的音
const glide = buildTrack([{ start: 0, end: 1, pitch: 0.2 }, { start: 1.2, end: 2, pitch: 0.6 }], C);
// 兩個片段 [0, 1)、[2, 3)，中間 1 秒休止
const rest = buildTrack([{ start: 0, end: 1, pitch: 0.5 }, { start: 2, end: 3, pitch: 0.5 }], C);

test('classify 四種狀態', () => {
  assert.equal(classify(blowOn, 0.5, C), STATE.HIT);
  assert.equal(classify(blowOn, null, C), STATE.WRONG_TIMING);                      // 有吹、沒有題目
  assert.equal(classify({ ...blowOn, pitch: 0.8 }, 0.5, C), STATE.WRONG_TIMING);   // 有吹、音高偏掉
  assert.equal(classify({ ...blowOn, breath: 0 }, 0.5, C), STATE.MISS);
  assert.equal(classify({ ...blowOn, breath: 0, pitch: 0.9 }, 0.5, C), STATE.MISS); // 漏吹不管音高
  assert.equal(classify({ ...blowOn, breath: 0 }, null, C), STATE.IDLE);
});

test('門檻剛好 50 算吹氣；active=false 當作沒吹', () => {
  assert.equal(classify({ ...blowOn, breath: 50 }, 0.5, C), STATE.HIT);
  assert.equal(classify({ ...blowOn, breath: 49 }, 0.5, C), STATE.MISS);
  assert.equal(classify({ ...blowOn, active: false }, 0.5, C), STATE.MISS);
});

test('滑音區中間，音高等於插值就命中', () => {
  const r = judgeFrame(glide, { ...blowOn, pitch: 0.4 }, 1.09, 1.1, C);
  assert.equal(r.state, STATE.HIT);
  assert.equal(r.lit.length, 1);
});

test('滑音區中間，音高停在前一個音就是吹錯時機', () => {
  const r = judgeFrame(glide, { ...blowOn, pitch: 0.2 }, 1.09, 1.1, C);
  assert.equal(r.state, STATE.WRONG_TIMING);
  assert.deepEqual(r.lit, []);
});

test('休止中吹氣是吹錯時機、不吹是待機', () => {
  assert.equal(judgeFrame(rest, blowOn, 1.49, 1.5, C).state, STATE.WRONG_TIMING);
  assert.equal(judgeFrame(rest, { ...blowOn, breath: 0 }, 1.49, 1.5, C).state, STATE.IDLE);
});

test('片段中不吹是漏吹', () => {
  assert.equal(judgeFrame(rest, { ...blowOn, breath: 0 }, 0.49, 0.5, C).state, STATE.MISS);
});

test('一幀跨過片段開頭，只從開頭算', () => {
  const r = judgeFrame(rest, blowOn, 1.9, 2.1, C);
  assert.equal(r.state, STATE.HIT);
  assert.deepEqual(r.lit, [{ segmentIndex: 1, from: 2, to: 2.1, target: 0.5 }]);
});

test('一幀跨過片段結尾，只亮到結尾（最後一幀不會漏掉）', () => {
  const r = judgeFrame(rest, blowOn, 0.9, 1.2, C);
  assert.equal(r.state, STATE.WRONG_TIMING); // t = 1.2 已經在休止
  assert.deepEqual(r.lit, [{ segmentIndex: 0, from: 0.9, to: 1, target: 0.5 }]);
});

test('一幀跨兩個片段，分成兩段記', () => {
  const r = judgeFrame(rest, blowOn, 0.9, 2.1, C);
  assert.deepEqual(r.lit, [
    { segmentIndex: 0, from: 0.9, to: 1, target: 0.5 },
    { segmentIndex: 1, from: 2, to: 2.1, target: 0.5 },
  ]);
});

test('沒吹氣就不亮', () => {
  assert.deepEqual(judgeFrame(rest, { ...blowOn, breath: 0 }, 0.4, 0.5, C).lit, []);
});

test('addLitInterval 相接合併、分開保留、回傳新陣列', () => {
  const orig = [[1, 1.1]];
  assert.deepEqual(addLitInterval(orig, 1.1, 1.2), [[1, 1.2]]);
  assert.deepEqual(addLitInterval(orig, 1.3, 1.4), [[1, 1.1], [1.3, 1.4]]);
  assert.deepEqual(orig, [[1, 1.1]]); // 原本的陣列沒被改
});

test('hitRate 的分母包含滑音區', () => {
  assert.equal(hitRate(glide, [[[0, 1]]]), 0.5);
});

test('hitRate 不算休止', () => {
  assert.equal(hitRate(rest, [[[0, 1]], []]), 0.5);
});

/** 模擬一個「完美玩家」用固定 FPS 玩完整首歌，回傳命中率 */
function simulatePerfect(fps) {
  const track = buildTrack(buildTimedNotes(TWINKLE.parts[0], TWINKLE.bpm), C);
  const end = track.segments[track.segments.length - 1].end;
  const lit = track.segments.map(() => []);
  let pitch = track.segments[0].notes[0].pitch;
  const dt = 1 / fps;
  for (let frame = 1; frame * dt <= end + dt; frame++) {
    const tPrev = (frame - 1) * dt;
    const t = frame * dt;
    const target = sampleTrack(track, t);
    if (target !== null) pitch = target; // 完美玩家：音高永遠對準「這一刻」的曲線（休止時停在原地）
    const r = judgeFrame(track, { breath: 100, pitch, active: true }, tPrev, t, C);
    for (const { segmentIndex, from, to } of r.lit) lit[segmentIndex] = addLitInterval(lit[segmentIndex], from, to);
  }
  return hitRate(track, lit);
}

test('60 Hz 和 144 Hz 命中率差距在 1% 內', () => {
  const r60 = simulatePerfect(60);
  const r144 = simulatePerfect(144);
  assert.ok(r60 > 0.97, `60 Hz 命中率 ${r60}`);
  assert.ok(r144 > 0.97, `144 Hz 命中率 ${r144}`);
  assert.ok(Math.abs(r60 - r144) < 0.01, `差距 ${Math.abs(r60 - r144)}`);
});

test('judgeFrame 亮的每一筆帶著判定用的曲線高度（grade.js 算誤差用）', () => {
  const flat = buildTrack([{ start: 0, end: 1, pitch: 0.5 }], C);
  const r = judgeFrame(flat, { breath: 100, pitch: 0.52, active: true }, 0.4, 0.45, C);
  assert.equal(r.lit.length, 1);
  assert.equal(r.lit[0].target, 0.5);
});
