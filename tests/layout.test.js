// 版面（src/ui/layout.js）的測試。執行：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitStage, placeCharacter } from '../src/ui/layout.js';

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

const view = { width: 1600, height: 900 };
const cfg = { characterHeight: 0.62, characterFootY: 0.96 };
const man = { imageWidth: 328, imageHeight: 774, outlet: { x: 232, y: 155 }, mirror: false };
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('placeCharacter：出口剛好落在偵測條上、腳底在 characterFootY', () => {
  const p = placeCharacter(man, 0.22, view, cfg);
  const scale = 558 / 774;
  assert.ok(near(p.outletX, 352));
  assert.ok(near(p.y + p.height, 864));
  assert.ok(near(p.height, 558));
  assert.ok(near(p.width, 328 * scale));
  assert.ok(near(p.x + 232 * scale, 352));
  assert.ok(near(p.outletY, p.y + 155 * scale));
});

test('placeCharacter：翻轉時用翻過來的出口位置', () => {
  const p = placeCharacter({ ...man, mirror: true }, 0.78, view, cfg);
  assert.ok(near(p.outletX, 1248));
  assert.ok(near(p.x + (328 - 232) * 558 / 774, 1248));
});
