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

/** 假的畫布 ctx：記錄 fillText 寫了什麼（和當時的字型），其他繪圖方法都當成什麼都不做 */
function fakeCtx() {
  const texts = [];
  const fonts = []; // 和 texts 一一對應：寫那段字時的 ctx.font
  const images = [];
  const ops = []; // 依序記錄畫了什麼：{ op: 'image' } 或 { op: 'stroke', 當下的線條設定 }
  return new Proxy({}, {
    get: (obj, key) => key === 'texts' ? texts
      : key === 'fonts' ? fonts
      : key === 'images' ? images
      : key === 'fillText' ? (t) => { texts.push(t); fonts.push(obj.font); }
      : key === 'drawImage' ? (img) => { images.push(img); ops.push({ op: 'image' }); }
      : key === 'stroke' ? () => ops.push({ op: 'stroke', strokeStyle: obj.strokeStyle, lineWidth: obj.lineWidth, lineCap: obj.lineCap })
      : key === 'scale' ? (x, y) => ops.push({ op: 'scale', x, y })
      : key === 'ops' ? ops
      : key in obj ? obj[key] : () => {},
    set: (obj, key, v) => { obj[key] = v; return true; },
  });
}

test('active 為 false 的玩家，畫面出現「找不到手」；active 為 true 不出現', () => {
  const track = buildTrack(buildTimedNotes(TWINKLE.parts[0], TWINKLE.bpm), CONFIG);
  const player = active => ({ last: { breath: 0, pitch: 0.5, active }, lit: track.segments.map(() => []), hitRate: () => 0, lastGrade: null, combo: 0 });
  const ctx = fakeCtx();
  drawFrame(ctx, { width: 1000, height: 600 }, { tracksByPlayer: [track, track], players: [player(false), player(true)], t: 0, config: CONFIG });
  assert.equal(ctx.texts.filter(t => t.includes('找不到手')).length, 1);
});

/** drawFrame 需要的最少狀態：兩條曲線、兩位不動的玩家 */
function frameState(characters) {
  const track = buildTrack(buildTimedNotes(TWINKLE.parts[0], TWINKLE.bpm), CONFIG);
  const player = { last: { breath: 0, pitch: 0.5, active: true }, lit: track.segments.map(() => []), hitRate: () => 0, lastGrade: null, combo: 0 };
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

// ---------- 角落（判定回饋）----------

const faceCells = CONFIG.characters.map(c => c.faces.cells);
/** 角落測試用的狀態：1P、2P 各自的最近一次判定和 Combo；人物圖沒載入，表情圖用 faceImage 決定 */
function cornerState({ lastGrade = null, combo = 0, faceImage = { complete: false } } = {}) {
  const track = buildTrack(buildTimedNotes(TWINKLE.parts[0], TWINKLE.bpm), CONFIG);
  const player = { last: { breath: 0, pitch: 0.5, active: true }, lit: track.segments.map(() => []), hitRate: () => 0, lastGrade, combo };
  const characters = [0, 1].map(i => ({ image: { complete: false }, outlet: { x: 0, y: 0 }, mirror: i === 1, faceImage, faces: faceCells[i] }));
  return { tracksByPlayer: [track, track], players: [player, player], t: 0.2, config: CONFIG, characters, faces: ['happy', 'happy'] };
}

test('角落畫判定字；Combo 2 以上才畫', () => {
  const one = fakeCtx();
  drawFrame(one, { width: 1600, height: 900 }, cornerState({ lastGrade: { grade: 'perfect', time: 0, noteIndex: 0, combo: 1 }, combo: 1 }));
  assert.ok(one.texts.includes('PERFECT'));
  assert.equal(one.texts.filter(t => t.includes('COMBO')).length, 0);
  const two = fakeCtx();
  drawFrame(two, { width: 1600, height: 900 }, cornerState({ lastGrade: { grade: 'perfect', time: 0, noteIndex: 1, combo: 2 }, combo: 2 }));
  assert.ok(two.texts.includes('2 COMBO'));
});

test('命中率移到角落第三行（字和原本一樣）', () => {
  const ctx = fakeCtx();
  drawFrame(ctx, { width: 1600, height: 900 }, cornerState());
  assert.ok(ctx.texts.includes('1P　命中率 0%'));
  assert.ok(ctx.texts.includes('2P　命中率 0%'));
});

test('命中率那行用中文字型（不用 Arial Black，英數和中文才一樣粗）', () => {
  const ctx = fakeCtx();
  drawFrame(ctx, { width: 1600, height: 900 }, cornerState());
  const font = ctx.fonts[ctx.texts.indexOf('1P　命中率 0%')];
  assert.ok(!font.includes('Arial Black'), font);
  assert.ok(font.includes('"PingFang TC", "Microsoft JhengHei"'), font);
});

test('表情圖還沒載入也照畫字、不丟例外', () => {
  const ctx = fakeCtx();
  assert.doesNotThrow(() => drawFrame(ctx, { width: 1600, height: 900 },
    cornerState({ lastGrade: { grade: 'perfect', time: 0, noteIndex: 0, combo: 1 } })));
  assert.ok(ctx.texts.includes('PERFECT'));
  assert.equal(ctx.images.length, 0);
});

test('表情圖載入後畫兩張表情，2P 的表情左右翻轉', () => {
  const ctx = fakeCtx();
  drawFrame(ctx, { width: 1600, height: 900 }, cornerState({ faceImage: { complete: true, naturalWidth: 326, naturalHeight: 798 } }));
  assert.equal(ctx.images.length, 2);
  assert.equal(ctx.ops.filter(o => o.op === 'scale' && o.x === -1 && o.y === 1).length, 1);
});
