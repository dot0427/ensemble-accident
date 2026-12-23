// 合併輸入（src/input/combine.js）的測試。執行：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CombinedInput } from '../src/input/combine.js';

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
