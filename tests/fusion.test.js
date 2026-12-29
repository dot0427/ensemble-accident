// 雙人融合（src/ui/fusion.js）的測試。執行：node --test tests/
// 設計見 docs/superpowers/specs/2026-12-29-fusion-design.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { buildTrack } from '../src/game/track.js';
import { shadeColor } from '../src/ui/growth.js';
import { touchingAt, bulgeFactor, coopColor, fusionStyle, bridgeTriangles } from '../src/ui/fusion.js';

const flat = buildTrack([{ start: 0, end: 10, pitch: 0.5 }], CONFIG);
const tracks = [flat, flat];
const logOf = breath => new Map(Array.from({ length: 41 }, (_, k) => [k, breath]));
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;
const coopSet = new Set(CONFIG.fusionColors.flatMap(c => [c, shadeColor(c, CONFIG.blockShade)]));

// ---------- 碰到 ----------

test('touchingAt：兩人同一刻都亮才算', () => {
  const lits = [[[[1, 3]]], [[[2, 4]]]];
  assert.equal(touchingAt(1.5, tracks, lits), false);
  assert.equal(touchingAt(2.5, tracks, lits), true);
  assert.equal(touchingAt(3.5, tracks, lits), false);
  assert.equal(touchingAt(2, tracks, [[[[1, 3]]], [[]]]), false);
});

test('touchingAt：曲線高度差太遠不算', () => {
  const lits = [[[[0, 5]]], [[[0, 5]]]];
  const high = buildTrack([{ start: 0, end: 10, pitch: 0.9 }], CONFIG); // 差 0.4 × 0.6 ＝ 0.24
  assert.equal(touchingAt(2, [flat, high], lits), false);
  const close = buildTrack([{ start: 0, end: 10, pitch: 0.55 }], CONFIG); // 差 0.03
  assert.equal(touchingAt(2, [flat, close], lits), true);
});

// ---------- 融合區 ----------

test('bulgeFactor：到中央最胖、融合區外是 1、走近中央只會變大', () => {
  assert.ok(near(bulgeFactor(10, 10), 1.4));
  assert.ok(near(bulgeFactor(10.6, 10), 1));
  assert.ok(near(bulgeFactor(10.3, 10), 1.2));
  assert.equal(bulgeFactor(9.9, 10), 1);
  let prev = 0;
  for (let c = 10.3; c <= 11 + 1e-9; c += 0.01) {
    const v = bulgeFactor(11, c);
    assert.ok(v >= prev - 1e-12, `centerTime ${c}：${v} < ${prev}`);
    prev = v;
  }
});

test('fusionStyle：融合區裡碰到的格子才有合作色', () => {
  const both = fusionStyle(tracks, [[[[0, 5]]], [[[0, 5]]]], 2);
  assert.ok(CONFIG.fusionColors.includes(both.coreColor({ key: 2.1, mid: 2.2 })));
  assert.equal(both.coreColor({ key: 2.9, mid: 3.0 }), null); // 融合區外
  assert.ok(near(both.bulgeAt(2), 1.4));
  assert.equal(both.bulgeAt(3), 1);
  const one = fusionStyle(tracks, [[[[0, 5]]], [[]]], 2);
  assert.equal(one.coreColor({ key: 2.1, mid: 2.2 }), null);
  assert.equal(one.bulgeAt(2), 1);
});

test('兩人同一個時間點的合作色一樣', () => {
  assert.equal(coopColor(2.1), coopColor(2.1));
  assert.ok(CONFIG.fusionColors.includes(coopColor(2.1)));
  // 用到不只一種合作色
  const used = new Set(Array.from({ length: 50 }, (_, i) => coopColor(i * 0.3)));
  assert.ok(used.size >= 2);
});

// ---------- 中線的連接面 ----------

test('bridgeTriangles：中央那一刻碰到才有連接面', () => {
  const logs = [logOf(80), logOf(80)];
  const tris = bridgeTriangles(tracks, [[[[0, 5]]], [[[0, 5]]]], logs, 2);
  assert.equal(tris.length, 2);
  for (const tri of tris) {
    assert.ok(coopSet.has(tri.color));
    for (const v of tri.vertices) assert.ok(Math.abs(Math.abs(v.dx) - CONFIG.fusionBridge) < 1e-12);
  }
  assert.deepEqual(bridgeTriangles(tracks, [[[[0, 5]]], [[]]], logs, 2), []);
});

test('連接面的顏色在同一個刻度間距內不變', () => {
  const lits = [[[[0, 5]]], [[[0, 5]]]];
  const logs = [logOf(80), logOf(80)];
  const a = bridgeTriangles(tracks, lits, logs, 2.01).map(t => t.color);
  const b = bridgeTriangles(tracks, lits, logs, 2.09).map(t => t.color);
  assert.deepEqual(a, b);
});

test('歌曲剛開始（centerTime 是負的）沒有連接面', () => {
  assert.deepEqual(bridgeTriangles(tracks, [[[[0, 5]]], [[[0, 5]]]], [logOf(80), logOf(80)], -3), []);
});

test('一人快停止時連接面跟著收細', () => {
  const tris = bridgeTriangles(tracks, [[[[0, 5]]], [[[0, 2.05]]]], [logOf(80), logOf(80)], 2);
  const rightTop = Math.max(...tris.flatMap(t => t.vertices).filter(v => v.dx > 0).map(v => v.offset));
  assert.ok(rightTop <= 0.06 * 1.4 * (0.05 / 0.3) + 1e-12, `右邊上緣 ${rightTop}`);
  const leftTop = Math.max(...tris.flatMap(t => t.vertices).filter(v => v.dx < 0).map(v => v.offset));
  assert.ok(leftTop > rightTop * 3); // 1P 還在吹，左邊沒有收細
});
