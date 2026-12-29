// 色塊生長（src/ui/growth.js）的測試。執行：node --test tests/
// 設計見 docs/superpowers/specs/2026-12-29-growth-design.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { buildTrack } from '../src/game/track.js';
import { TWINKLE, buildTimedNotes } from '../src/game/chart.js';
import { skeletonPoints, hash01, growthTriangles, shadeColor, breathWidth, cellTriangles } from '../src/ui/growth.js';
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

// ---------- 給雙人融合用的小工具和 style 參數（見 docs/superpowers/specs/2026-12-29-fusion-design.md）----------

test('breathWidth：門檻是最細、100 是最胖、超出範圍夾住、沒有紀錄是最細', () => {
  assert.ok(near(breathWidth(50), 0.022));
  assert.ok(near(breathWidth(100), 0.06));
  assert.ok(near(breathWidth(130), 0.06));
  assert.ok(near(breathWidth(40), 0.022));
  assert.ok(near(breathWidth(undefined), 0.022));
  assert.ok(near(breathWidth(80), 0.022 + 0.038 * 0.6));
});

test('cellTriangles：沒有 core 是兩個三角形，有 core 是三層六個', () => {
  const L = { time: 0, pitch: 0.5, up: 0.1, down: 0.1 };
  const R = { time: 1, pitch: 0.5, up: 0.1, down: 0.1 };
  const one = cellTriangles(L, R, { top: '#599B9D' }, CONFIG);
  assert.deepEqual(one.map(t => t.color), ['#599B9D', shadeColor('#599B9D', CONFIG.blockShade)]);
  const three = cellTriangles(L, R, { top: '#599B9D', core: '#F1E4BD', bottom: '#BD6066' }, CONFIG);
  assert.deepEqual(three.map(t => t.color), ['#599B9D', '#F1E4BD', '#BD6066'].flatMap(c => [c, shadeColor(c, CONFIG.blockShade)]));
  // 中間層（第 2、3 個）的頂點只在 ±0.1 × fusionCore 之間
  for (const tri of three.slice(2, 4)) for (const v of tri.vertices) assert.ok(Math.abs(v.offset) <= 0.1 * CONFIG.fusionCore + 1e-12);
  // 上層的頂端是 +0.1、下層的底是 −0.1
  assert.ok(three[0].vertices.some(v => near(v.offset, 0.1)));
  assert.ok(three[5].vertices.some(v => near(v.offset, -0.1)));
});

test('style 是 null 時和原本一樣', () => {
  const track = twinkle(0);
  assert.deepEqual(growthTriangles(track, allLit(track), bigLog(80), 0, CONFIG, null, null),
    growthTriangles(track, allLit(track), bigLog(80), 0, CONFIG));
});

test('style.bulgeAt 讓骨架點變胖', () => {
  const style = { bulgeAt: t => (t > 1.4 && t < 1.6 ? 2 : 1), coreColor: () => null };
  const plain = growthTriangles(flat, [[[0, 3]]], logOf(80), 0, C);
  const fat = growthTriangles(flat, [[[0, 3]]], logOf(80), 0, C, null, style);
  const topAt = (tris, time) => tris.flatMap(t => t.vertices).find(v => near(v.time, time, 1e-6) && v.offset > 0).offset;
  assert.ok(near(topAt(fat, 1.5), 2 * topAt(plain, 1.5)));
  assert.ok(near(topAt(fat, 1.2), topAt(plain, 1.2)));
});

test('style.coreColor 讓那一格變三層', () => {
  const style = { bulgeAt: () => 1, coreColor: ({ mid }) => (mid > 1.5 && mid < 1.8 ? '#F1E4BD' : null) };
  const plain = growthTriangles(flat, [[[0, 3]]], logOf(80), 0, C);
  const styled = growthTriangles(flat, [[[0, 3]]], logOf(80), 0, C, null, style);
  assert.equal(styled.length, plain.length + 4); // 一格從 2 個變 6 個
  const core = styled.filter(t => t.color === '#F1E4BD');
  assert.equal(core.length, 1);
  const i = styled.indexOf(core[0]);
  assert.ok(CONFIG.blockColors[0].includes(styled[i - 2].color)); // 上層
  assert.ok(CONFIG.blockColors[0].includes(styled[i + 2].color)); // 下層
});

// ---------- 畫面瑕疵修正（2026-12-30）：滑音蓋不住、轉角露灰邊、小色點 ----------

const glideTrack = buildTrack([{ start: 0, end: 1, pitch: 0.2 }, { start: 1.2, end: 2, pitch: 0.8 }], CONFIG);

test('滑音中間有骨架點，跟著 S 形曲線彎（不是一條直線蓋過去）', () => {
  const points = skeletonPoints(glideTrack, glideTrack.segments[0], 0.5, 1.5, logOf(80), 0, CONFIG);
  const inGlide = points.filter(p => p.base > 1 + 1e-6 && p.base < 1.2 - 1e-6);
  assert.equal(inGlide.length, CONFIG.blockGlideParts - 1);
  for (const p of inGlide) assert.ok(near(p.pitch, sampleTrack(glideTrack, p.time)));
});

test('只有刻度點會錯開；轉角和滑音裡的點不錯開（色塊不會切到轉角、露出灰邊）', () => {
  const points = skeletonPoints(glideTrack, glideTrack.segments[0], 0, 2, logOf(80), 0, CONFIG);
  const fixed = points.filter(p => p.base >= 1 - 1e-6 && p.base <= 1.2 + 1e-6); // 轉角 1、1.2 和中間的滑音點
  assert.ok(fixed.length >= CONFIG.blockGlideParts + 1);
  for (const p of fixed) assert.equal(p.time, p.base);
  const ticks = points.filter(p => p.base < 0.95 && p.base > 0);
  assert.ok(ticks.some(p => p.time !== p.base)); // 刻度點照樣錯開
});

test('骨架點帶著曲線的斜率 slope（音高／秒）：平的地方 0、滑音正中間最陡', () => {
  const points = skeletonPoints(glideTrack, glideTrack.segments[0], 0, 2, logOf(80), 0, C);
  assert.equal(at(points, 0.6).slope, 0);
  assert.ok(near(at(points, 1).slope, 0, 0.01)); // smoothstep 兩端斜率是 0（用前後一點點的高度差估計，約 0.002，和最陡的 4.5 比可以忽略）
  const mid = at(points, 1.1);
  assert.ok(near(mid.slope, 1.5 * 0.6 / 0.2, 1e-3), `${mid.slope}`); // 正中間斜率 ＝ 1.5 × 高度差 ÷ 滑音長
});

test('三角形的頂點也帶著 slope（畫面用它決定往哪個方向長）', () => {
  const tris = growthTriangles(glideTrack, [[[0.5, 1.5]]], logOf(80), 0, C);
  const vs = tris.flatMap(t => t.vertices);
  assert.ok(vs.every(v => typeof v.slope === 'number'));
  assert.ok(vs.some(v => v.slope > 1));
});

test('整塊最寬都不到 blockMinWidth 的小色點不畫；稍微長一點的照畫', () => {
  // 0.29–0.31：跨過刻度 0.3 只有 0.02 秒，最寬 0.06 × 0.01 ÷ 0.3 ＝ 0.002
  assert.deepEqual(growthTriangles(flat, [[[0.29, 0.31]]], logOf(100), 0, C), []);
  // 0.25–0.35：最寬 0.06 × 0.05 ÷ 0.3 ＝ 0.01
  assert.ok(growthTriangles(flat, [[[0.25, 0.35]]], logOf(100), 0, C).length > 0);
});

test('滑音中間的點比較細：最寬 blockGlideWidth，剛好蓋得住灰線（轉彎處才不會往外岔出去）', () => {
  const points = skeletonPoints(glideTrack, glideTrack.segments[0], 0, 2, logOf(100), 0, CONFIG);
  const inGlide = points.filter(p => p.base > 1 + 1e-6 && p.base < 1.2 - 1e-6);
  assert.ok(inGlide.length > 0);
  for (const p of inGlide) {
    assert.ok(p.up <= CONFIG.blockGlideWidth + 1e-12 && p.down <= CONFIG.blockGlideWidth + 1e-12, `${p.up}`);
    assert.ok(p.up >= CONFIG.trackLineWidth / 2 && p.down >= CONFIG.trackLineWidth / 2, `${p.up}`);
  }
});
