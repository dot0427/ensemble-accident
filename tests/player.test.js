// 玩家（src/game/player.js）的測試。執行：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { STATE } from '../src/game/judge.js';
import { Player, ticksIn } from '../src/game/player.js';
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

// ---------- 吹氣紀錄（色塊生長用，見 docs/superpowers/specs/2026-12-29-growth-design.md「吹氣紀錄」）----------

test('ticksIn：每個刻度只落在一幀', () => {
  assert.deepEqual(ticksIn(0, 0.3, 0.3), [0]);
  assert.deepEqual(ticksIn(0.3, 0.6, 0.3), [1]);
  assert.deepEqual(ticksIn(0.31, 0.59, 0.3), []);
  // 0 到 3 秒切成 1/60 秒的幀（幀邊界用 n / 60 算，不累加），串起來每個刻度剛好出現一次
  const all = [];
  for (let n = 0; n < 180; n++) all.push(...ticksIn(n / 60, (n + 1) / 60, 0.3));
  assert.deepEqual(all, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('breathLog 記下每個刻度當下的吹氣值', () => {
  const track = buildTrack([{ start: 0, end: 10, pitch: 0.5 }], CONFIG);
  const input = fakeInput({ ...blowOn, breath: 70 });
  const p = new Player(0, input);
  p.reset(track, CONFIG);
  p.update(track, 0.25, 0.32, CONFIG);
  assert.equal(p.breathLog.get(1), 70);
  input.value = { ...blowOn, breath: 90 };
  p.update(track, 0.32, 0.4, CONFIG); // 這一幀沒有經過刻度
  assert.equal(p.breathLog.get(1), 70);
  assert.equal(p.breathLog.size, 1);
});

test('breathLog 和更新率無關', () => {
  const track = buildTrack([{ start: 0, end: 10, pitch: 0.5 }], CONFIG);
  const logAt = fps => {
    // 吹氣值只在兩個刻度的正中間換，所以不管哪一幀記下刻度，讀到的值都一樣
    const input = { now: 0, read() { return { ...blowOn, breath: [55, 100, 70, 90][Math.floor((this.now + 0.15) / 0.3) % 4] }; } };
    const p = new Player(0, input);
    p.reset(track, CONFIG);
    for (let n = 0; n < 6 * fps; n++) {
      input.now = (n + 1) / fps;
      p.update(track, n / fps, (n + 1) / fps, CONFIG);
    }
    return [...p.breathLog.entries()];
  };
  const log60 = logAt(60);
  assert.deepEqual(logAt(144), log60);
  assert.equal(log60.length, 20);
});

test('maxDt 夾掉的時間沒有紀錄', () => {
  const track = buildTrack([{ start: 0, end: 10, pitch: 0.5 }], CONFIG);
  const p = new Player(0, fakeInput(blowOn));
  p.reset(track, CONFIG);
  p.update(track, 0, 4.85, CONFIG); // from 被夾成 4.75
  assert.deepEqual([...p.breathLog.keys()], [16]);
});

test('reset 清空 breathLog', () => {
  const track = buildTrack([{ start: 0, end: 10, pitch: 0.5 }], CONFIG);
  const p = new Player(0, fakeInput(blowOn));
  p.reset(track, CONFIG);
  run(p, track, 0, 1);
  assert.ok(p.breathLog.size > 0);
  p.reset(track, CONFIG);
  assert.equal(p.breathLog.size, 0);
});
