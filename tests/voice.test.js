// 一位玩家的聲音節點（src/audio/voice.js）的測試。執行：node --test tests/
// 用假的 AudioContext（tests/audioFakes.js），只檢查「設定了什麼值」，聽起來好不好要開喇叭聽。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeAudioContext, last } from './audioFakes.js';
import { Voice } from '../src/audio/voice.js';
import { SOUND } from '../src/audio/sound.js';
import { RECORDER, SAX } from '../src/audio/instruments.js';

const near = (a, b) => Math.abs(a - b) < 1e-9;

function makeVoice(preset = SAX) {
  const ctx = new FakeAudioContext();
  return new Voice(ctx, preset, ctx.destination);
}

test('靜音時音量目標是 0', () => {
  const voice = makeVoice();
  voice.update({ mode: SOUND.SILENT, frequency: 440, breath: 0 }, 1);
  assert.deepEqual(last(voice.out.gain), ['setTargetAtTime', 0, 1]);
});

test('正常聲音：音量照吹氣、沒有破音', () => {
  const voice = makeVoice(SAX);
  voice.update({ mode: SOUND.TONE, frequency: 440, breath: 100 }, 1);
  assert.ok(near(last(voice.out.gain)[1], SAX.volume * 1));
  assert.equal(last(voice.wet.gain)[1], 0);
  assert.equal(last(voice.dry.gain)[1], 1);
});

test('破音：濕聲全開', () => {
  const voice = makeVoice(SAX);
  voice.update({ mode: SOUND.DISTORTED, frequency: 440, breath: 80 }, 1);
  assert.equal(last(voice.wet.gain)[1], 1);
  assert.equal(last(voice.dry.gain)[1], 0);
});

test('直笛吹太用力會尖叫', () => {
  const voice = makeVoice(RECORDER);
  voice.update({ mode: SOUND.TONE, frequency: 880, breath: 100 }, 1);
  assert.ok(near(last(voice.wet.gain)[1], RECORDER.screamAmount));
});

test('從靜音開始出聲，頻率直接到位（不會從舊音高滑過來）', () => {
  const voice = makeVoice();
  voice.update({ mode: SOUND.SILENT, frequency: 440, breath: 0 }, 1);
  voice.update({ mode: SOUND.TONE, frequency: 300, breath: 80 }, 1.1);
  assert.ok(voice.osc.frequency.calls.some(c => c[0] === 'setValueAtTime' && c[1] === 300));
  voice.update({ mode: SOUND.TONE, frequency: 320, breath: 80 }, 1.2);
  assert.deepEqual(last(voice.osc.frequency).slice(0, 2), ['setTargetAtTime', 320]);
});

test('起音氣音只在靜音變成出聲時觸發', () => {
  const voice = makeVoice(SAX);
  voice.update({ mode: SOUND.SILENT, frequency: 440, breath: 0 }, 1);
  const before = voice.attackGain.gain.calls.length;
  voice.update({ mode: SOUND.TONE, frequency: 440, breath: 80 }, 1.1);
  const afterAttack = voice.attackGain.gain.calls.length;
  assert.ok(afterAttack > before);
  voice.update({ mode: SOUND.TONE, frequency: 440, breath: 80 }, 1.2);
  assert.equal(voice.attackGain.gain.calls.length, afterAttack);
  assert.equal(makeVoice(RECORDER).attackGain, null);
});

test('silence 把音量平滑降到 0，下一次出聲會再起音', () => {
  const voice = makeVoice(SAX);
  voice.update({ mode: SOUND.TONE, frequency: 440, breath: 80 }, 1);
  voice.silence(5);
  assert.deepEqual(last(voice.out.gain), ['setTargetAtTime', 0, 5]);
  const before = voice.attackGain.gain.calls.length;
  voice.update({ mode: SOUND.TONE, frequency: 440, breath: 80 }, 6);
  assert.ok(voice.attackGain.gain.calls.length > before);
});
