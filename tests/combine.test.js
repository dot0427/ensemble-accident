// 合併輸入（src/input/combine.js）的測試。執行：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CombinedInput, pickInput } from '../src/input/combine.js';

test('吹氣來自 breathFrom，音高和 active 來自 pitchFrom', () => {
  const c = new CombinedInput({
    breathFrom: { read: () => ({ breath: 100, pitch: 0.1, active: true }) },
    pitchFrom: { read: () => ({ breath: 0, pitch: 0.7, active: false }) },
  });
  assert.deepEqual(c.read(), { breath: 100, pitch: 0.7, active: false });
});

test('每個來源每次只讀一次（鍵盤的 read 會推進連發計時）', () => {
  let a = 0, b = 0;
  const c = new CombinedInput({
    breathFrom: { read: () => (a++, { breath: 0, pitch: 0, active: true }) },
    pitchFrom: { read: () => (b++, { breath: 0, pitch: 0, active: true }) },
  });
  c.read();
  assert.deepEqual([a, b], [1, 1]);
});

// ---------- pickInput：吹氣（麥克風／鍵盤）× 音高（手勢／鍵盤）四種組合 ----------

const kb = { read: () => ({ breath: 100, pitch: 0.2, active: true }) };
const ges = { read: () => ({ breath: 0, pitch: 0.9, active: false }) };
const mic = { read: () => ({ breath: 30, pitch: 0.5, active: true }) };

test('pickInput：鍵盤＋鍵盤直接回傳鍵盤本身（不包 CombinedInput，避免讀兩次）', () => {
  assert.equal(pickInput({ breathMode: 'keyboard', pitchMode: 'keyboard', keyboard: kb, gesture: ges, mic }), kb);
});

test('pickInput：麥克風＋鍵盤 → breath 來自麥克風，pitch、active 來自鍵盤', () => {
  assert.deepEqual(pickInput({ breathMode: 'mic', pitchMode: 'keyboard', keyboard: kb, gesture: ges, mic }).read(),
    { breath: 30, pitch: 0.2, active: true });
});

test('pickInput：麥克風＋手勢 → breath 來自麥克風，pitch、active 來自手勢；鍵盤＋手勢 → breath 來自鍵盤', () => {
  assert.deepEqual(pickInput({ breathMode: 'mic', pitchMode: 'gesture', keyboard: kb, gesture: ges, mic }).read(),
    { breath: 30, pitch: 0.9, active: false });
  assert.deepEqual(pickInput({ breathMode: 'keyboard', pitchMode: 'gesture', keyboard: kb, gesture: ges, mic }).read(),
    { breath: 100, pitch: 0.9, active: false });
});
