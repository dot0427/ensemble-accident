// 聲音的純計算（src/audio/sound.js）和樂器參數（src/audio/instruments.js）的測試。執行：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import {
  SOUND, SoundModeTracker, pitchToFrequency, breathToVolume, breathToCutoff, screamAmountFor,
} from '../src/audio/sound.js';
import { RECORDER, SAX, INSTRUMENTS } from '../src/audio/instruments.js';

const C = { ...CONFIG, breathThreshold: 50, soundWrongGrace: 0.2, midiLow: 58, midiHigh: 71 };
const near = (a, b) => Math.abs(a - b) < 1e-6;

/** 休止中一直吹，吹到破音為止 */
function blowUntilDistorted(tracker) {
  for (let i = 0; i < 5; i++) tracker.update(true, false, 0.05);
  assert.equal(tracker.update(true, false, 0.05), SOUND.DISTORTED);
}

test('沒吹氣就是靜音', () => {
  const tracker = new SoundModeTracker(C);
  assert.equal(tracker.update(false, true, 0.016), SOUND.SILENT);
  assert.equal(tracker.update(false, false, 0.016), SOUND.SILENT);
});

test('有題目時吹氣是正常聲音（音高偏掉也一樣）', () => {
  assert.equal(new SoundModeTracker(C).update(true, true, 0.016), SOUND.TONE);
});

test('休止中吹不到 0.2 秒還是正常聲音、超過就破音', () => {
  const tracker = new SoundModeTracker(C);
  assert.equal(tracker.update(true, false, 0.05), SOUND.TONE);
  assert.equal(tracker.update(true, false, 0.05), SOUND.TONE);      // 0.1 秒
  tracker.update(true, false, 0.05);
  tracker.update(true, false, 0.05);
  assert.equal(tracker.update(true, false, 0.05), SOUND.DISTORTED); // 0.25 秒
});

test('停止吹氣或題目出現，破音計時歸零', () => {
  const a = new SoundModeTracker(C);
  blowUntilDistorted(a);
  assert.equal(a.update(false, false, 0.016), SOUND.SILENT);
  assert.equal(a.update(true, false, 0.05), SOUND.TONE);

  const b = new SoundModeTracker(C);
  blowUntilDistorted(b);
  assert.equal(b.update(true, true, 0.016), SOUND.TONE);
  assert.equal(b.update(true, false, 0.05), SOUND.TONE);
});

test('reset 歸零', () => {
  const tracker = new SoundModeTracker(C);
  blowUntilDistorted(tracker);
  tracker.reset();
  assert.equal(tracker.update(true, false, 0.05), SOUND.TONE);
});

test('pitchToFrequency：pitch 0／1 是 A#3／B4，直笛高八度', () => {
  assert.ok(near(pitchToFrequency(0, 0, C), 440 * 2 ** ((58 - 69) / 12)));   // 約 233.08 Hz
  assert.ok(near(pitchToFrequency(1, 0, C), 440 * 2 ** ((71 - 69) / 12)));   // 約 493.88 Hz
  assert.ok(near(pitchToFrequency(0, 1, C), 2 * pitchToFrequency(0, 0, C)));
});

test('breathToVolume：門檻 0.5、滿 1.0', () => {
  assert.equal(breathToVolume(50, C), 0.5);
  assert.equal(breathToVolume(100, C), 1);
  assert.equal(breathToVolume(75, C), 0.75);
  assert.equal(breathToVolume(30, C), 0.5);   // 低於門檻夾住
  assert.equal(breathToVolume(120, C), 1);
});

test('breathToCutoff：門檻 filterLow、滿 filterHigh', () => {
  const preset = { filterLow: 1000, filterHigh: 3000 };
  assert.equal(breathToCutoff(50, preset, C), 1000);
  assert.equal(breathToCutoff(100, preset, C), 3000);
  assert.equal(breathToCutoff(75, preset, C), 2000);
});

test('screamAmountFor：只有超過 screamBreath 才尖叫', () => {
  const preset = { screamBreath: 90, screamAmount: 0.6 };
  assert.equal(screamAmountFor(89, preset), 0);
  assert.ok(near(screamAmountFor(95, preset), 0.3));
  assert.ok(near(screamAmountFor(100, preset), 0.6));
  assert.equal(screamAmountFor(100, { screamBreath: null, screamAmount: 0.6 }), 0);
});

test('樂器參數：直笛高八度、薩克斯風原音域，欄位齊全', () => {
  assert.equal(RECORDER.octave, 1);
  assert.equal(SAX.octave, 0);
  for (const preset of [RECORDER, SAX]) {
    assert.ok(preset.wave && preset.volume > 0, preset.name);
    assert.ok(preset.filterLow < preset.filterHigh, preset.name);
  }
  assert.deepEqual(INSTRUMENTS, [RECORDER, SAX]);
});
