// 版面（src/ui/layout.js）的測試。執行：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitStage } from '../src/ui/layout.js';

test('16:9 視窗剛好填滿', () => {
  assert.deepEqual(fitStage(1920, 1080), { x: 0, y: 0, width: 1920, height: 1080 });
});

test('比較寬的視窗：左右補空白、置中', () => {
  assert.deepEqual(fitStage(2560, 1080), { x: 320, y: 0, width: 1920, height: 1080 });
});

test('比較高的視窗：上下補空白、置中', () => {
  assert.deepEqual(fitStage(1024, 768), { x: 0, y: 96, width: 1024, height: 576 });
});

test('寬高是 0 不會出現 NaN', () => {
  assert.deepEqual(fitStage(0, 0), { x: 0, y: 0, width: 0, height: 0 });
});
