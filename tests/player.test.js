// 玩家（src/game/player.js）的測試。執行：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { STATE } from '../src/game/judge.js';
import { Player } from '../src/game/player.js';
import { buildTrack } from '../src/game/track.js';
import { GRADE } from '../src/game/grade.js';

/** 假的輸入來源：read() 回傳固定的值 */
function fakeInput(value) {
  return { value, read() { return this.value; } };
}
const blowOn = { breath: 100, pitch: 0.5, active: true };
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('update 記錄亮區段並更新狀態', () => {
  const track = buildTrack([{ start: 1, end: 2, pitch: 0.5 }], CONFIG);
  const p = new Player(0, fakeInput(blowOn));
  p.reset(track, CONFIG);
  p.update(track, 0.95, 1.05, CONFIG);
  assert.equal(p.state, STATE.HIT);
  assert.equal(p.lit[0].length, 1);
  assert.ok(near(p.lit[0][0][0], 1) && near(p.lit[0][0][1], 1.05));
  assert.deepEqual(p.last, blowOn);
});

test('long gap credits at most maxDt', () => {
  const track = buildTrack([{ start: 0, end: 10, pitch: 0.5 }], CONFIG);
  const p = new Player(0, fakeInput(blowOn));
  p.reset(track, CONFIG);
  p.update(track, 0, 5, CONFIG);
  assert.equal(p.lit[0].length, 1);
  assert.ok(near(p.lit[0][0][0], 4.9) && near(p.lit[0][0][1], 5));
});

test('reset clears previous game', () => {
  const track = buildTrack([{ start: 0, end: 1, pitch: 0.5 }], CONFIG);
  const p = new Player(0, fakeInput(blowOn));
  p.reset(track, CONFIG);
  p.update(track, 0, 0.05, CONFIG);
  p.reset(track, CONFIG);
  assert.deepEqual(p.lit, [[]]);
  assert.equal(p.state, STATE.IDLE);
  assert.equal(p.hitRate(track), 0);
});

test('setInput 之後改讀新的輸入來源', () => {
  const track = buildTrack([{ start: 0, end: 1, pitch: 0.5 }], CONFIG);
  const p = new Player(1, fakeInput(blowOn));
  p.reset(track, CONFIG);
  p.setInput(fakeInput({ ...blowOn, breath: 0 }));
  p.update(track, 0, 0.05, CONFIG);
  assert.equal(p.state, STATE.MISS);
});

test('hitRate 照亮的長度計算', () => {
  const track = buildTrack([{ start: 0, end: 1, pitch: 0.5 }], CONFIG);
  const p = new Player(0, fakeInput(blowOn));
  p.reset(track, CONFIG);
  p.update(track, 0, 0.05, CONFIG);
  assert.ok(near(p.hitRate(track), 0.05));
});

test('亮區段不會被之後的失誤蓋掉', () => {
  const track = buildTrack([{ start: 1, end: 2, pitch: 0.5 }], CONFIG);
  const input = fakeInput(blowOn);
  const p = new Player(0, input);
  p.reset(track, CONFIG);
  p.update(track, 1, 1.05, CONFIG);
  input.value = { ...blowOn, pitch: 0.9 }; // 音高偏掉
  p.update(track, 1.05, 1.1, CONFIG);
  assert.equal(p.lit[0].length, 1);
  assert.ok(near(p.lit[0][0][0], 1) && near(p.lit[0][0][1], 1.05));
});

test('再玩一次：reset 依片段數清空', () => {
  const track = buildTrack([{ start: 0, end: 1, pitch: 0.5 }, { start: 2, end: 3, pitch: 0.5 }], CONFIG);
  const p = new Player(0, fakeInput(blowOn));
  p.reset(track, CONFIG);
  p.update(track, 0, 0.05, CONFIG);
  p.reset(track, CONFIG);
  assert.deepEqual(p.lit, [[], []]);
});

/** 從 from 到 to 每 1/60 秒跑一幀 */
function run(p, track, from, to) {
  let tPrev = from;
  for (let k = 1; tPrev < to - 1e-9; k++) {
    const t = Math.min(to, from + k / 60);
    p.update(track, tPrev, t, CONFIG);
    tPrev = t;
  }
}

test('每幀把判定交給 NoteTracker：對準吹完一個音後 lastGrade 是 PERFECT、combo 1', () => {
  const track = buildTrack([{ start: 0, end: 1, pitch: 0.5 }], CONFIG);
  const p = new Player(0, fakeInput(blowOn));
  p.reset(track, CONFIG);
  assert.equal(p.lastGrade, null);
  run(p, track, 0, 1.1);
  assert.equal(p.lastGrade.grade, GRADE.PERFECT);
  assert.equal(p.combo, 1);
  assert.equal(p.maxCombo, 1);
  assert.equal(p.counts.perfect, 1);
});

test('reset 清掉 lastGrade、combo、counts（再玩一次不會帶著上一局的判定）', () => {
  const track = buildTrack([{ start: 0, end: 1, pitch: 0.5 }], CONFIG);
  const p = new Player(0, fakeInput(blowOn));
  p.reset(track, CONFIG);
  run(p, track, 0, 1.1);
  p.reset(track, CONFIG);
  assert.equal(p.lastGrade, null);
  assert.equal(p.combo, 0);
  assert.equal(p.maxCombo, 0);
  assert.deepEqual(p.counts, { perfect: 0, good: 0, bad: 0, miss: 0 });
});
