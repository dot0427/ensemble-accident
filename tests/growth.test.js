// 色塊生長（src/ui/growth.js）的測試。執行：node --test tests/
// 設計見 docs/superpowers/specs/2026-12-29-growth-design.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { buildTrack } from '../src/game/track.js';
import { TWINKLE, buildTimedNotes } from '../src/game/chart.js';
import { skeletonPoints, hash01, growthTriangles, shadeColor } from '../src/ui/growth.js';
import { Player } from '../src/game/player.js';
import { sampleTrack } from '../src/game/track.js';

// 去掉錯落（粗細係數、時間錯開），方便算精確值
const C = { ...CONFIG, blockJitter: 0, blockShift: 0 };
const flat = buildTrack([{ start: 0, end: 10, pitch: 0.5 }], CONFIG);
const seg = flat.segments[0];
/** 刻度 0–40 的吹氣值都是 breath */
const logOf = breath => new Map(Array.from({ length: 41 }, (_, k) => [k, breath]));
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;
/** 骨架點中 base 等於 time 的那一點 */
const at = (points, time) => points.find(p => near(p.base, time, 1e-6));

// ---------- 骨架點 ----------

test('尖端寬度是 0、刻度都有骨架點', () => {
  const points = skeletonPoints(flat, seg, 0.1, 1.0, logOf(80), 0, C);
  const bases = points.map(p => p.base);
  [0.1, 0.3, 0.6, 0.9, 1.0].forEach((b, i) => assert.ok(near(bases[i], b), JSON.stringify(bases)));
  assert.equal(points.length, 5);
  for (const tip of [points[0], points[points.length - 1]]) {
    assert.equal(tip.up, 0);
    assert.equal(tip.down, 0);
  }
});

test('粗細跟吹氣：100 比 55 胖；鍵盤 80 每個刻度一樣粗', () => {
  const middle = points => points.filter(p => p.base > 0.6 - 1e-6 && p.base < 2.4 + 1e-6);
  for (const p of middle(skeletonPoints(flat, seg, 0, 3, logOf(100), 0, C))) assert.ok(near(p.up, 0.06) && near(p.down, 0.06));
  for (const p of middle(skeletonPoints(flat, seg, 0, 3, logOf(55), 0, C))) assert.ok(near(p.up, 0.022 + 0.038 * 0.1));
  const keyboard = middle(skeletonPoints(flat, seg, 0, 3, logOf(80), 0, C));
  assert.ok(keyboard.length >= 7);
  for (const p of keyboard) assert.ok(near(p.up, 0.022 + 0.038 * 0.6) && near(p.down, 0.022 + 0.038 * 0.6));
});

test('吹氣超出範圍夾在 blockWidth 之內', () => {
  assert.ok(near(at(skeletonPoints(flat, seg, 0, 3, logOf(40), 0, C), 1.5).up, 0.022));
  assert.ok(near(at(skeletonPoints(flat, seg, 0, 3, logOf(130), 0, C), 1.5).up, 0.06));
});

test('沒有紀錄的刻度用最細', () => {
  assert.ok(near(at(skeletonPoints(flat, seg, 0, 3, new Map(), 0, C), 1.5).up, 0.022));
});

test('轉角：音和滑音的交界有骨架點', () => {
  const glide = buildTrack([{ start: 0, end: 1, pitch: 0.2 }, { start: 1.2, end: 2, pitch: 0.8 }], CONFIG);
  // 刻度 3（0.9 秒）吹 60、刻度 4（1.2 秒）吹 100
  const log = new Map([[1, 50], [2, 50], [3, 60], [4, 100]]);
  const points = skeletonPoints(glide, glide.segments[0], 0.5, 1.5, log, 0, C);
  const corner1 = at(points, 1);
  const corner2 = at(points, 1.2); // 1.2 秒剛好也是刻度，合併成一點
  assert.ok(corner1 && corner2, JSON.stringify(points.map(p => p.base)));
  assert.equal(points.filter(p => near(p.base, 1.2, 1e-6)).length, 1);
  assert.ok(near(corner1.up, 0.022 + 0.038 * 0.2));  // 用前面最近的刻度 3
  assert.ok(near(corner2.up, 0.06 * (0.3 / 0.3)));   // 刻度 4；離尾端 1.5 剛好一個刻度間距
  assert.ok(near(corner2.pitch, 0.8));
});

test('兩端收細：離尖端不到一個刻度間距的點按比例變細', () => {
  assert.ok(near(at(skeletonPoints(flat, seg, 0, 1.0, logOf(100), 0, C), 0.9).up, 0.06 * (0.1 / 0.3)));
  assert.ok(near(at(skeletonPoints(flat, seg, 0.25, 3, logOf(100), 0, C), 0.3).up, 0.06 * (0.05 / 0.3)));
});

test('前端平順：越過刻度的前後兩幀寬度只差一點點', () => {
  assert.equal(at(skeletonPoints(flat, seg, 0, 0.6 - 1 / 60, logOf(100), 0, C), 0.6), undefined);
  const p = at(skeletonPoints(flat, seg, 0, 0.6 + 1 / 60, logOf(100), 0, C), 0.6);
  assert.ok(p && p.up <= 0.06 * (1 / 60) / 0.3 + 1e-12, JSON.stringify(p));
});

test('極短的亮區段幾乎是 0 寬', () => {
  const points = skeletonPoints(flat, seg, 0.29, 0.31, logOf(100), 0, C);
  assert.equal(points.length, 3);
  assert.ok(points[1].up <= 0.06 * 0.01 / 0.3 + 1e-12 && points[1].down <= 0.06 * 0.01 / 0.3 + 1e-12);
});

test('穩定：最前端繼續長，早一個刻度間距以上的點不變', () => {
  const log = new Map(Array.from({ length: 41 }, (_, k) => [k, 55 + (k * 17) % 46]));
  const early = points => points.filter(p => p.base < 2 - 0.3);
  const a = early(skeletonPoints(flat, seg, 0, 2, log, 0, CONFIG));
  const b = early(skeletonPoints(flat, seg, 0, 2.5, log, 0, CONFIG));
  assert.ok(a.length >= 5);
  assert.deepEqual(b, a);
});

test('錯開不會打亂順序（TWINKLE 兩個聲部、吹氣 50 和 100）', () => {
  for (const part of TWINKLE.parts) {
    const track = buildTrack(buildTimedNotes(part, TWINKLE.bpm), CONFIG);
    for (const breath of [50, 100]) {
      const log = new Map(Array.from({ length: 400 }, (_, k) => [k, breath]));
      for (const [playerIndex, s] of [0, 1].flatMap(p => track.segments.map(s => [p, s]))) {
        const points = skeletonPoints(track, s, s.start, s.end, log, playerIndex, CONFIG);
        for (let i = 1; i < points.length; i++) assert.ok(points[i].time > points[i - 1].time, `第 ${i} 點時間沒有遞增`);
        for (const p of points) assert.ok(p.up >= 0 && p.down >= 0 && p.pitch !== null);
      }
    }
  }
});

test('同一點每次算都一樣、1P 和 2P 錯落不同', () => {
  const log = logOf(80);
  assert.deepEqual(skeletonPoints(flat, seg, 0, 3, log, 0, CONFIG), skeletonPoints(flat, seg, 0, 3, log, 0, CONFIG));
  const p1 = skeletonPoints(flat, seg, 0, 3, log, 0, CONFIG).map(p => p.up);
  const p2 = skeletonPoints(flat, seg, 0, 3, log, 1, CONFIG).map(p => p.up);
  assert.notDeepEqual(p1, p2);
});

test('hash01 在 [0, 1) 而且固定', () => {
  const values = [];
  for (let ms = 0; ms < 1000; ms++) {
    for (const p of [0, 1]) {
      for (const salt of [0, 1, 2, 3]) {
        const v = hash01(p, ms, salt);
        assert.ok(v >= 0 && v < 1);
        assert.equal(hash01(p, ms, salt), v);
        if (p === 0 && salt === 0) values.push(v);
      }
    }
  }
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  assert.ok(mean > 0.4 && mean < 0.6, `平均 ${mean}`);
});

// ---------- 三角形和顏色 ----------

const twinkle = i => buildTrack(buildTimedNotes(TWINKLE.parts[i], TWINKLE.bpm), CONFIG);
/** 每個片段整段都亮 */
const allLit = track => track.segments.map(s => [[s.start, s.end]]);
const bigLog = breath => new Map(Array.from({ length: 400 }, (_, k) => [k, breath]));

test('每一格兩個三角形', () => {
  const triangles = growthTriangles(flat, [[[0.1, 1.0]]], logOf(80), 0, CONFIG);
  assert.equal(triangles.length, 8); // 5 個骨架點 → 4 格 → 8 個三角形
  for (const tri of triangles) assert.equal(tri.vertices.length, 3);
});

test('中間沒有骨架點的亮區段沒有面積，不產生三角形（不然描邊會畫出一條細線）', () => {
  // 0.31–0.5 秒中間沒有刻度、也沒有轉角：只有兩個尖端
  assert.deepEqual(growthTriangles(flat, [[[0.31, 0.5]]], logOf(100), 0, CONFIG), []);
});

test('shadeColor：每個通道乘 (1 − amount)', () => {
  assert.equal(shadeColor('#ffffff', 0.5), '#808080');
  assert.equal(shadeColor('#599B9D', 0), '#599b9d');
});

test('色系：1P 冷色、2P 暖色，第二個三角形較暗', () => {
  for (const playerIndex of [0, 1]) {
    const track = twinkle(playerIndex);
    const palette = CONFIG.blockColors[playerIndex];
    const shaded = palette.map(c => shadeColor(c, CONFIG.blockShade));
    const triangles = growthTriangles(track, allLit(track), bigLog(80), playerIndex, CONFIG);
    assert.ok(triangles.length > 100);
    triangles.forEach((tri, i) => assert.ok((i % 2 === 0 ? palette : shaded).includes(tri.color), `${i}: ${tri.color}`));
    const used = new Set(triangles.filter((_, i) => i % 2 === 0).map(t => t.color));
    assert.ok(used.size >= (playerIndex === 0 ? 2 : 3), `用到 ${used.size} 種`);
  }
});

test('不回頭：之後另一段亮了，原本那塊不變', () => {
  const before = growthTriangles(flat, [[[0, 1]]], logOf(80), 0, CONFIG);
  const after = growthTriangles(flat, [[[0, 1], [2, 3]]], logOf(80), 0, CONFIG);
  assert.ok(after.length > before.length);
  assert.deepEqual(after.slice(0, before.length), before);
});

test('裁切範圍不改變形狀（只能整段略過）', () => {
  const full = growthTriangles(flat, [[[0, 3]]], logOf(80), 0, CONFIG);
  assert.deepEqual(growthTriangles(flat, [[[0, 3]]], logOf(80), 0, CONFIG, [1.5, 10]), full);
  assert.deepEqual(growthTriangles(flat, [[[0, 3]]], logOf(80), 0, CONFIG, [3.5, 10]), []);
});

test('一直亮到片段結尾：頂點的 pitch 不是 null', () => {
  const triangles = growthTriangles(flat, [[[0, 10]]], logOf(80), 0, CONFIG);
  for (const tri of triangles) for (const v of tri.vertices) assert.equal(v.pitch, 0.5);
});

test('上方頂點在曲線上面、下方頂點在曲線下面（offset 的正負）', () => {
  const [first] = growthTriangles(flat, [[[0, 1]]], logOf(80), 0, CONFIG);
  // 第一個三角形是（上 i、上 i+1、下 i）：第一格左邊是尖端，offset 0；上 i+1 > 0
  assert.equal(first.vertices[0].offset, 0);
  assert.ok(first.vertices[1].offset > 0);
  const second = growthTriangles(flat, [[[0, 1]]], logOf(80), 0, CONFIG)[1];
  assert.ok(second.vertices[1].offset < 0); // （上 i+1、下 i+1、下 i）的下 i+1
});

test('更新率無關：60 Hz 和 144 Hz 長出一樣的色塊', () => {
  const track = twinkle(0);
  const notes = track.segments.flatMap(s => s.notes);
  const grow = fps => {
    // 吹氣值只在兩個刻度正中間換；音高跟著曲線（休止中用最後一個開始的音），一直吹
    const input = {
      now: 0,
      read() {
        const now = this.now;
        const lastNote = notes.filter(n => n.start <= now).pop();
        const pitch = sampleTrack(track, now) ?? lastNote?.pitch ?? 0.5;
        return { breath: [55, 100, 70, 90][Math.floor((now + 0.15) / 0.3 + 4) % 4], pitch, active: true };
      },
    };
    const p = new Player(0, input);
    p.reset(track, CONFIG);
    for (let n = -fps; n < 6 * fps; n++) {
      input.now = (n + 1) / fps;
      p.update(track, n / fps, (n + 1) / fps, CONFIG);
    }
    return growthTriangles(track, p.lit, p.breathLog, 0, CONFIG);
  };
  const a = grow(60);
  const b = grow(144);
  assert.ok(a.length > 20);
  assert.equal(b.length, a.length);
  a.forEach((tri, i) => {
    assert.equal(b[i].color, tri.color);
    tri.vertices.forEach((v, j) => {
      const w = b[i].vertices[j];
      assert.ok(near(v.time, w.time, 1e-6) && near(v.pitch, w.pitch, 1e-6) && near(v.offset, w.offset, 1e-6), `${i}/${j}`);
    });
  });
});
