// 畫面座標換算（src/ui/render.js）的測試。執行：node --test tests/
// drawFrame 的樣子要在瀏覽器裡看；這裡測純計算，以及用假的 ctx 檢查畫了哪些文字。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { timeToX, pitchToY, drawFrame, visibleTimeRange, COLORS } from '../src/ui/render.js';
import { buildTrack } from '../src/game/track.js';
import { TWINKLE, buildTimedNotes } from '../src/game/chart.js';

test('timeToX：1P 從左邊緣進來，抵達偵測條（22%）的時刻就是音符時間', () => {
  assert.ok(Math.abs(timeToX(10 + CONFIG.leadIn, 10, 0, 1000, CONFIG)) < 1e-9); // 還有 leadIn 秒才到 → 左邊緣
  assert.ok(Math.abs(timeToX(10, 10, 0, 1000, CONFIG) - 220) < 1e-9); // 正在偵測條
});

test('timeToX：2P 從右邊緣進來，偵測條在 78%', () => {
  assert.ok(Math.abs(timeToX(10 + CONFIG.leadIn, 10, 1, 1000, CONFIG) - 1000) < 1e-9); // 還有 leadIn 秒才到 → 右邊緣
  assert.ok(Math.abs(timeToX(10, 10, 1, 1000, CONFIG) - 780) < 1e-9);
});

test('pitchToY：高音在上（20%），低音在下（80%）', () => {
  assert.equal(pitchToY(1, 1000), 200);
  assert.equal(pitchToY(0, 1000), 800);
  assert.equal(pitchToY(0.5, 1000), 500);
});

test('visibleTimeRange：題目從邊緣進來到中央消失', () => {
  const cfg = { ...CONFIG, leadIn: 2, barX: [0.3, 0.7] };
  const [t0, t1] = visibleTimeRange(10, cfg);
  assert.ok(Math.abs(t0 - (10 - 2 * (0.5 - 0.3) / 0.3)) < 1e-9); // 走過偵測條後還要這麼久才到中央
  assert.equal(t1, 12);                                           // leadIn 秒後才會到偵測條的，剛好在邊緣
});

/** 假的畫布 ctx：記錄 fillText 寫了什麼，其他繪圖方法都當成什麼都不做 */
function fakeCtx() {
  const texts = [];
  const images = [];
  const ops = []; // 依序記錄畫了什麼：{ op: 'image' } 或 { op: 'stroke', 當下的線條設定 }
  return new Proxy({}, {
    get: (obj, key) => key === 'texts' ? texts
      : key === 'images' ? images
      : key === 'fillText' ? (t) => texts.push(t)
      : key === 'drawImage' ? (img) => { images.push(img); ops.push({ op: 'image' }); }
      : key === 'stroke' ? () => ops.push({ op: 'stroke', strokeStyle: obj.strokeStyle, lineWidth: obj.lineWidth, lineCap: obj.lineCap })
      : key === 'ops' ? ops
      : key in obj ? obj[key] : () => {},
    set: (obj, key, v) => { obj[key] = v; return true; },
  });
}

test('active 為 false 的玩家，畫面出現「找不到手」；active 為 true 不出現', () => {
  const track = buildTrack(buildTimedNotes(TWINKLE.parts[0], TWINKLE.bpm), CONFIG);
  const player = active => ({ last: { breath: 0, pitch: 0.5, active }, lit: track.segments.map(() => []), hitRate: () => 0 });
  const ctx = fakeCtx();
  drawFrame(ctx, { width: 1000, height: 600 }, { tracksByPlayer: [track, track], players: [player(false), player(true)], t: 0, config: CONFIG });
  assert.equal(ctx.texts.filter(t => t.includes('找不到手')).length, 1);
});

/** drawFrame 需要的最少狀態：兩條曲線、兩位不動的玩家 */
function frameState(characters) {
  const track = buildTrack(buildTimedNotes(TWINKLE.parts[0], TWINKLE.bpm), CONFIG);
  const player = { last: { breath: 0, pitch: 0.5, active: true }, lit: track.segments.map(() => []), hitRate: () => 0 };
  return { tracksByPlayer: [track, track], players: [player, player], t: 0, config: CONFIG, characters };
}
const loadedImage = { complete: true, naturalWidth: 328, naturalHeight: 774 };

test('人物圖載入好了才畫', () => {
  const ctx = fakeCtx();
  drawFrame(ctx, { width: 1600, height: 900 }, frameState([
    { image: loadedImage, outlet: { x: 232, y: 155 }, mirror: false },
    { image: loadedImage, outlet: { x: 232, y: 155 }, mirror: true },
  ]));
  assert.equal(ctx.images.length, 2);
});

test('人物圖還沒載入或載入失敗就不畫，也不出錯', () => {
  const ctx = fakeCtx();
  drawFrame(ctx, { width: 1600, height: 900 }, frameState([
    { image: { complete: false, naturalWidth: 0, naturalHeight: 0 }, outlet: { x: 0, y: 0 }, mirror: false },
    { image: { complete: true, naturalWidth: 0, naturalHeight: 0 }, outlet: { x: 0, y: 0 }, mirror: true },
    null,
  ]));
  assert.equal(ctx.images.length, 0);
  drawFrame(ctx, { width: 1600, height: 900 }, frameState(undefined)); // 沒傳 characters 也可以
  assert.equal(ctx.images.length, 0);
});

test('題目曲線用平頭：畫面上的灰線不會比判定的範圍長', () => {
  // 圓頭會在片段兩端各多出半個線寬（約 0.46 秒），玩家看到灰線碰到點就吹，卻被判吹錯時機
  const ctx = fakeCtx();
  const view = { width: 1600, height: 900 };
  const state = frameState([]);
  state.t = 1; // 第一句正在通過偵測條
  drawFrame(ctx, view, state);
  const thickness = CONFIG.trackLineWidth * view.height;
  const trackStrokes = ctx.ops.filter(o => o.op === 'stroke' && o.lineWidth === thickness);
  assert.ok(trackStrokes.length > 0);
  assert.ok(trackStrokes.every(o => o.lineCap === 'butt'), JSON.stringify(trackStrokes.map(o => o.lineCap)));
});

test('偵測條畫在人物上面，不會被人物圖擋住', () => {
  const ctx = fakeCtx();
  drawFrame(ctx, { width: 1600, height: 900 }, frameState([
    { image: loadedImage, outlet: { x: 232, y: 155 }, mirror: false },
    { image: loadedImage, outlet: { x: 232, y: 155 }, mirror: true },
  ]));
  const lastImage = ctx.ops.map(o => o.op).lastIndexOf('image');
  const barsAfter = ctx.ops.slice(lastImage).filter(o => o.op === 'stroke' && o.strokeStyle === COLORS.line);
  assert.ok(barsAfter.length >= 2, `人物之後畫的偵測條：${barsAfter.length} 條`);
});

test('灰線畫得比判定範圍細：點在線上一定算對準', () => {
  // 判定範圍的高度 ＝ 2 × 容許誤差 × 音域高度（舞台高的 60%）
  assert.ok(CONFIG.trackLineWidth <= 2 * CONFIG.pitchTolerance * 0.6);
});

test('題目曲線畫在人物後面', () => {
  const ctx = fakeCtx();
  const view = { width: 1600, height: 900 };
  const state = frameState([
    { image: loadedImage, outlet: { x: 232, y: 155 }, mirror: false },
    { image: loadedImage, outlet: { x: 232, y: 155 }, mirror: true },
  ]);
  state.t = 1;
  drawFrame(ctx, view, state);
  const thickness = CONFIG.trackLineWidth * view.height;
  const ops = ctx.ops;
  const lastTrack = ops.map(o => o.op === 'stroke' && o.lineWidth === thickness).lastIndexOf(true);
  const firstImage = ops.map(o => o.op).indexOf('image');
  assert.ok(lastTrack >= 0 && firstImage > lastTrack, `最後一筆曲線 ${lastTrack}、第一張人物 ${firstImage}`);
});
