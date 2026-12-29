// 雙人融合（src/ui/fusion.js）的測試。執行：node --test tests/
// 設計見 docs/superpowers/specs/2026-12-29-fusion-design.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { buildTrack } from '../src/game/track.js';
import { shadeColor, growthTriangles } from '../src/ui/growth.js';
import { touchingAt, bulgeFactor, coopColor, fusionStyle, bridgeTriangles, duetTriangles } from '../src/ui/fusion.js';
import { breathWidth } from '../src/ui/growth.js';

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
  const Z = CONFIG.fusionZone; // 融合區的長度跟著設定走，調 fusionZone 時測試不用改
  assert.ok(near(bulgeFactor(10 + Z, 10), 1));
  assert.ok(near(bulgeFactor(10 + Z / 2, 10), 1.2));
  assert.equal(bulgeFactor(10 + Z + 0.1, 10), 1);
  assert.ok(near(bulgeFactor(9.9, 10), 1.4)); // 已經過了中央（被裁掉的那一側）維持最胖，不會縮回去
  let prev = 0;
  for (let c = 11 - Z; c <= 11.5 + 1e-9; c += 0.01) { // 從融合區外緣一路看到超過中央之後
    const v = bulgeFactor(11, c);
    assert.ok(v >= prev - 1e-12, `centerTime ${c}：${v} < ${prev}`);
    prev = v;
  }
});

test('fusionStyle：融合區裡碰到的格子才有合作色', () => {
  const both = fusionStyle(tracks, [[[[0, 5]]], [[[0, 5]]]], 2);
  assert.ok(CONFIG.fusionColors.includes(both.coreColor({ key: 2.1, mid: 2.2 })));
  const outside = 2 + CONFIG.fusionZone + 0.1;
  assert.equal(both.coreColor({ key: outside - 0.1, mid: outside }), null); // 融合區外
  assert.ok(near(both.bulgeAt(2), 1.4));
  assert.equal(both.bulgeAt(outside), 1);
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

test('融合的色塊在中線上的高度一路往前走都不會突然縮回去（不閃爍）', () => {
  const C0 = { ...CONFIG, blockJitter: 0, blockShift: 0 };
  const lits = [[[[0, 6]]], [[[0, 6]]]];
  const log = logOf(80);
  /** centerTime 那一刻色塊上緣（在中線上）的高度：上緣頂點依時間內插 */
  const topAtCenter = c => {
    const tris = growthTriangles(flat, lits[0], log, 0, C0, null, fusionStyle(tracks, lits, c, C0));
    const tops = new Map();
    for (const v of tris.flatMap(t => t.vertices)) tops.set(v.time, Math.max(tops.get(v.time) ?? 0, v.offset));
    const pts = [...tops].sort((a, b) => a[0] - b[0]);
    const j = pts.findIndex(([time]) => time >= c);
    const [[t0, y0], [t1, y1]] = [pts[j - 1], pts[j]];
    return y0 + (y1 - y0) * (c - t0) / (t1 - t0);
  };
  let prev = topAtCenter(1.9);
  for (let c = 1.9 + 1 / 60; c < 3; c += 1 / 60) {
    const now = topAtCenter(c);
    assert.ok(now >= prev * 0.97, `centerTime ${c.toFixed(3)}：${prev.toFixed(4)} → ${now.toFixed(4)}`);
    prev = now;
  }
});

test('融合區：剛過中央的格子還是有合作色', () => {
  const style = fusionStyle(tracks, [[[[0, 5]]], [[[0, 5]]]], 2);
  assert.ok(CONFIG.fusionColors.includes(style.coreColor({ key: 1.8, mid: 1.95 })));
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

// ---------- 結算的合奏作品 ----------

const C = { ...CONFIG, blockJitter: 0, blockShift: 0 }; // 去掉錯落，方便算精確值
const withShade = colors => new Set(colors.flatMap(c => [c, shadeColor(c, CONFIG.blockShade)]));
const p1Set = withShade(CONFIG.blockColors[0]);
const p2Set = withShade(CONFIG.blockColors[1]);
/** 作品裡 base（這裡沒有錯開，就是頂點的 time）等於 time 的上緣、下緣 offset */
const edgeAt = (tris, time) => {
  const vs = tris.flatMap(t => t.vertices).filter(v => near(v.time, time, 1e-6));
  return { up: Math.max(...vs.map(v => v.offset)), down: Math.min(...vs.map(v => v.offset)) };
};

test('作品：只有一人吹對就只有那人的顏色', () => {
  const tris = duetTriangles(tracks, [[[[0, 6]]], [[]]], [logOf(80), logOf(80)], C);
  assert.ok(tris.length > 0);
  for (const tri of tris) assert.ok(p1Set.has(tri.color), tri.color);
});

test('作品：兩人都沒吹 → 沒有三角形', () => {
  assert.deepEqual(duetTriangles(tracks, [[[]], [[]]], [new Map(), new Map()], C), []);
});

test('作品：兩人一起吹對是三層，上層 1P、中間合作、下層 2P', () => {
  const tris = duetTriangles(tracks, [[[[0, 6]]], [[[0, 6]]]], [logOf(80), logOf(80)], C);
  assert.equal(tris.length % 6, 0);
  for (let i = 0; i < tris.length; i += 6) {
    assert.ok(p1Set.has(tris[i].color), `上層 ${tris[i].color}`);
    assert.ok(coopSet.has(tris[i + 2].color), `中間 ${tris[i + 2].color}`);
    assert.ok(p2Set.has(tris[i + 4].color), `下層 ${tris[i + 4].color}`);
  }
});

test('作品：上半寬跟 1P 的吹氣、下半寬跟 2P 的吹氣', () => {
  const tris = duetTriangles(tracks, [[[[0, 6]]], [[[0, 6]]]], [logOf(100), logOf(55)], C);
  const { up, down } = edgeAt(tris, 2.7);
  assert.ok(near(up, 0.06 * 1.4), `上緣 ${up}`);
  assert.ok(near(down, -(0.022 + 0.0038) * 1.4), `下緣 ${down}`);
});

test('作品：一人亮到兩人亮的交界沒有斷差', () => {
  const tris = duetTriangles(tracks, [[[[0, 6]]], [[[2.7, 6]]]], [logOf(80), logOf(80)], C);
  assert.ok(near(edgeAt(tris, 1.8).up, breathWidth(80)));
  assert.ok(near(edgeAt(tris, 3.6).up, breathWidth(80) * 1.4));
  // 每個時間點只有一組上下緣（沒有同一個 x 上兩種寬度的垂直斷差）
  for (const time of [1.8, 2.7, 3.6]) {
    const ups = new Set(tris.flatMap(t => t.vertices).filter(v => near(v.time, time, 1e-6) && v.offset > 0.03).map(v => v.offset.toFixed(9)));
    assert.equal(ups.size, 1, `${time}：${[...ups]}`);
  }
});

test('作品：格子間距是 artStep', () => {
  const tris = duetTriangles(tracks, [[[[0, 6]]], [[[0, 6]]]], [logOf(80), logOf(80)], C);
  for (const v of tris.flatMap(t => t.vertices)) {
    const k = v.time / CONFIG.artStep;
    assert.ok(Math.abs(k - Math.round(k)) < 1e-6 || near(v.time, 6, 1e-6), `${v.time}`);
  }
});

test('作品：同樣的紀錄算兩次一樣', () => {
  const lits = [[[[0, 6]]], [[[2, 8]]]];
  const logs = [logOf(70), logOf(90)];
  assert.deepEqual(duetTriangles(tracks, lits, logs), duetTriangles(tracks, lits, logs));
});
