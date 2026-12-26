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
const cfg = { characterHeight: 0.62, characterFootY: 0.96, characterGap: 0 };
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

test('placeCharacter：characterGap 讓人物往外站（1P 往左、2P 往右）', () => {
  const gapCfg = { ...cfg, characterGap: 0.035 };
  const left = placeCharacter(man, 0.22, view, gapCfg);
  assert.ok(near(left.outletX, (0.22 - 0.035) * 1600));
  assert.ok(near(left.x + 232 * 558 / 774, left.outletX));
  const right = placeCharacter({ ...man, mirror: true }, 0.78, view, gapCfg);
  assert.ok(near(right.outletX, (0.78 + 0.035) * 1600));
  assert.ok(near(right.x + (328 - 232) * 558 / 774, right.outletX));
});

test('設定值：人物身體不會碰到偵測條', async () => {
  // 原圖量到的不透明範圍：男生最右邊 x=285、女生最右邊 x=270（翻轉前）
  const { CONFIG } = await import('../src/game/config.js');
  const stage = { width: 1600, height: 900 };
  const [p1, p2] = CONFIG.characters;
  const man1 = placeCharacter({ imageWidth: 328, imageHeight: 774, outlet: p1.outlet, mirror: p1.mirror }, CONFIG.barX[0], stage, CONFIG);
  const scale1 = man1.height / 774;
  assert.ok(man1.x + 285 * scale1 < CONFIG.barX[0] * stage.width, '1P 的身體越過偵測條');
  const woman = placeCharacter({ imageWidth: 320, imageHeight: 814, outlet: p2.outlet, mirror: p2.mirror }, CONFIG.barX[1], stage, CONFIG);
  const scale2 = woman.height / 814;
  assert.ok(woman.x + (320 - 270) * scale2 > CONFIG.barX[1] * stage.width, '2P 的身體越過偵測條');
});
