// 每個音的判定（src/game/grade.js）的測試。執行：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { buildTrack, sampleTrack } from '../src/game/track.js';
import { judgeFrame, isBlowing } from '../src/game/judge.js';
import { GRADE, gradeNote, NoteTracker } from '../src/game/grade.js';

// 測試自己寫死門檻，之後調 config.js 不會讓這些測試壞掉
const C = {
  ...CONFIG, pitchTolerance: 0.1, chartRestGap: 0.3, breathThreshold: 50,
  gradePerfectLit: 0.8, gradePerfectError: 0.04, gradeGoodLit: 0.5, gradeMinBlow: 0.1,
};

/** 1 秒長的音的統計 */
const stats = (litSeconds, error, blowSeconds) => ({ duration: 1, litSeconds, errorSum: litSeconds * error, blowSeconds });

test('gradeNote：亮 0.9、誤差 0.02 → PERFECT', () => {
  assert.equal(gradeNote(stats(0.9, 0.02, 1), C), GRADE.PERFECT);
});

test('gradeNote：亮 0.9 但誤差 0.06 → GOOD；亮 0.6 → GOOD', () => {
  assert.equal(gradeNote(stats(0.9, 0.06, 1), C), GRADE.GOOD);
  assert.equal(gradeNote(stats(0.6, 0.02, 1), C), GRADE.GOOD);
});

test('gradeNote：亮 0.3、吹 0.4 秒 → BAD；吹 0.05 秒或沒吹 → MISS', () => {
  assert.equal(gradeNote(stats(0.3, 0.02, 0.4), C), GRADE.BAD);
  assert.equal(gradeNote(stats(0, 0, 0.05), C), GRADE.MISS);
  assert.equal(gradeNote(stats(0, 0, 0), C), GRADE.MISS);
});

test('gradeNote：門檻邊界（0.8／0.04／0.5／0.1）算過', () => {
  assert.equal(gradeNote(stats(0.8, 0.04, 1), C), GRADE.PERFECT);
  assert.equal(gradeNote(stats(0.5, 0.06, 1), C), GRADE.GOOD);
  assert.equal(gradeNote(stats(0, 0, 0.1), C), GRADE.BAD);
});

// 三個音：0–1 秒、1.2–2 秒（中間 0.2 秒是滑音），4–5 秒（前面是休止）
const track = buildTrack([
  { start: 0, end: 1, pitch: 0.5 },
  { start: 1.2, end: 2, pitch: 0.6 },
  { start: 4, end: 5, pitch: 0.5 },
], C);

const NONE = { breath: 0, pitch: 0, active: true };
/** 對準曲線吹（休止中不吹） */
const aligned = t => {
  const target = sampleTrack(track, t);
  return target === null ? NONE : { breath: 100, pitch: target, active: true };
};

/** 從 0 到 6 秒，每 1/fps 秒跑一幀：judgeFrame 算亮的部分，再交給 tracker。回傳所有判定事件 */
function play(tracker, fps, inputAt) {
  const events = [];
  let tPrev = 0;
  for (let k = 1; k <= 6 * fps; k++) {
    const t = k / fps;
    const input = inputAt(t);
    const { lit } = judgeFrame(track, input, tPrev, t, C);
    events.push(...tracker.update({ from: tPrev, to: t, blowing: isBlowing(input, C), pitch: input.pitch, lit }));
    tPrev = t;
  }
  return events;
}

test('一個音吹滿 → 音結束那一幀產生一次 PERFECT，之後不再重複', () => {
  const events = play(new NoteTracker(track, C), 60, aligned);
  assert.deepEqual(events.map(e => e.grade), ['perfect', 'perfect', 'perfect']);
  assert.deepEqual(events.map(e => e.noteIndex), [0, 1, 2]);
  assert.ok(events[0].time >= 1 && events[0].time <= 1 + 1 / 60 + 1e-9);
});

test('一幀跨過兩個音的結束 → 兩個判定依序產生（例如切換分頁回來）', () => {
  const tracker = new NoteTracker(track, C);
  const events = tracker.update({ from: 0, to: 2.5, blowing: false, pitch: 0, lit: [] });
  assert.deepEqual(events.map(e => e.grade), ['miss', 'miss']);
  assert.deepEqual(events.map(e => e.noteIndex), [0, 1]);
});

test('Combo：PERFECT、GOOD 加 1，BAD、MISS 歸零；最高 Combo；四種計數', () => {
  const tracker = new NoteTracker(track, C);
  const events = play(tracker, 60, t => (t < 3 ? aligned(t) : NONE));
  assert.deepEqual(events.map(e => e.combo), [1, 2, 0]);
  assert.equal(tracker.maxCombo, 2);
  assert.equal(tracker.combo, 0);
  assert.deepEqual(tracker.counts, { perfect: 2, good: 0, bad: 0, miss: 1 });
});

test('滑音時間吹氣、對準，不影響前後兩個音（兩個都是 MISS）', () => {
  const events = play(new NoteTracker(track, C), 60, t => (t >= 1 && t <= 1.2 ? aligned(t) : NONE));
  assert.deepEqual(events.map(e => e.grade), ['miss', 'miss', 'miss']);
});

test('60 Hz 和 144 Hz 跑同一段輸入，判定一樣', () => {
  const inputAt = t => {
    if (t < 0.7) return aligned(t);                                    // 音 0 前七成對準
    if (t < 1) return { breath: 100, pitch: 0.7, active: true };       // 音 0 後三成偏很多
    if (t >= 1.2 && t < 2) return { breath: 100, pitch: 0.65, active: true }; // 音 1 偏 0.05（還算亮，但不夠準）
    return NONE;                                                        // 音 2 不吹
  };
  const at60 = play(new NoteTracker(track, C), 60, inputAt).map(e => e.grade);
  const at144 = play(new NoteTracker(track, C), 144, inputAt).map(e => e.grade);
  assert.deepEqual(at60, ['good', 'good', 'miss']);
  assert.deepEqual(at144, at60);
});

test('曲線大部分亮（六成）就不會是 BAD 或 MISS', () => {
  const events = play(new NoteTracker(track, C), 60, t => (t < 0.6 ? aligned(t) : NONE));
  assert.equal(events[0].grade, 'good');
});

test('reset 歸零，可以再玩一次', () => {
  const tracker = new NoteTracker(track, C);
  play(tracker, 60, aligned);
  tracker.reset();
  assert.equal(tracker.combo, 0);
  assert.equal(tracker.maxCombo, 0);
  assert.deepEqual(tracker.counts, { perfect: 0, good: 0, bad: 0, miss: 0 });
  assert.equal(play(tracker, 60, aligned).length, 3);
  assert.equal(tracker.noteCount, 3);
});
