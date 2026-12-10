// 吐槽（src/ui/roast.js）的測試。執行：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROASTS, pickRoast } from '../src/ui/roast.js';

test('每一段至少 3 句', () => {
  for (const band of ['excellent', 'good', 'poor', 'disaster']) {
    assert.ok(ROASTS[band].length >= 3, band);
  }
});

test('命中率分段的邊界', () => {
  assert.ok(ROASTS.excellent.includes(pickRoast(0.8)));
  assert.ok(ROASTS.good.includes(pickRoast(0.79)));
  assert.ok(ROASTS.good.includes(pickRoast(0.5)));
  assert.ok(ROASTS.poor.includes(pickRoast(0.2)));
  assert.ok(ROASTS.disaster.includes(pickRoast(0.19)));
});

test('用 random 參數決定挑哪一句', () => {
  assert.equal(pickRoast(1, () => 0), ROASTS.excellent[0]);
  assert.equal(pickRoast(1, () => 0.999), ROASTS.excellent[ROASTS.excellent.length - 1]);
});
