// 聲音總管（src/audio/engine.js）的測試。執行：node --test tests/
// 用假的 AudioContext（tests/audioFakes.js）和假的 fetch，不會真的載入檔案或發聲。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeAudioContext, last } from './audioFakes.js';
import { AudioEngine } from '../src/audio/engine.js';
import { pitchToFrequency } from '../src/audio/sound.js';
import { buildTrack } from '../src/game/track.js';
import { CONFIG } from '../src/game/config.js';

const near = (a, b) => Math.abs(a - b) < 1e-6;

/** 假的 fetch：成功時回傳一小段資料，calls 記錄呼叫次數 */
function okFetch() {
  const fn = async () => { fn.calls++; return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) }; };
  fn.calls = 0;
  return fn;
}
const failFetch = async () => { throw new Error('找不到檔案'); };

/** 建一個 engine；quiet 時把 console.warn 換掉（載入失敗的警告不印出來） */
function makeEngine(fetchFn = okFetch()) {
  const ctx = new FakeAudioContext();
  const engine = new AudioEngine({ ctx, fetchFn });
  return { ctx, engine };
}

/** 兩位玩家，都在吹氣、音高 0 */
const players = (breath = 80) => [0, 1].map(() => ({ last: { breath, pitch: 0, active: true } }));
/** 一條題目：1–2 秒有音，其他時間是休止 */
const track = buildTrack([{ start: 1, end: 2, pitch: 0 }], CONFIG);
const tracks = [track, track];

test('load 成功後 buffer 有值，重複呼叫只載入一次', async () => {
  const fetchFn = okFetch();
  const { engine } = makeEngine(fetchFn);
  await engine.load();
  await engine.load();
  assert.ok(engine.buffer);
  assert.equal(fetchFn.calls, 1);
});

test('load 失敗：buffer 是 null、不丟例外，startSong 照常', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { ctx, engine } = makeEngine(failFetch);
  await engine.load();
  assert.equal(engine.buffer, null);
  engine.startSong(1);
  assert.equal(ctx.nodesOf('buffersource').filter(n => n.buffer && !n.loop).length, 0);
});

/** 伴奏的 source（不是氣音用的循環噪音） */
const accompanimentSources = ctx => ctx.nodesOf('buffersource').filter(n => !n.loop);

test('startSong 把伴奏排在 startTime，伴奏不經過 limiter', async () => {
  const { ctx, engine } = makeEngine();
  await engine.load();
  engine.startSong(1.1);
  const [source] = accompanimentSources(ctx);
  assert.deepEqual(source.started[0], [1.1, 0]);
  const gain = source.connections[0];
  assert.equal(gain.gain.value, CONFIG.accompanimentGain);
  assert.equal(gain.connections[0], ctx.destination);
});

test('再開一局會停掉上一局的伴奏（不會兩份疊在一起）', async () => {
  const { ctx, engine } = makeEngine();
  await engine.load();
  engine.startSong(1);
  engine.startSong(5);
  const [first] = accompanimentSources(ctx);
  assert.ok(first.stopped.length > 0);
});

test('update：有題目時吹氣 → 正常聲音，用玩家的音高和樂器的八度', async () => {
  const { engine } = makeEngine();
  await engine.load();
  engine.startSong(0);
  engine.update(players(), tracks, 1.5, 0.016);
  const [v1, v2] = engine.voices;
  assert.ok(near(last(v1.osc.frequency)[1], pitchToFrequency(0, 1)));
  assert.ok(near(last(v2.osc.frequency)[1], pitchToFrequency(0, 0)));
  assert.ok(last(v1.out.gain)[1] > 0);
  assert.ok(last(v2.out.gain)[1] > 0);
});

test('update：dt 很大也最多算 maxDt（切換分頁回來不會馬上破音）', async () => {
  const { engine } = makeEngine();
  await engine.load();
  engine.startSong(0);
  engine.update(players(), tracks, 5, 5);  // 休止中吹氣，一幀 5 秒
  assert.notEqual(last(engine.voices[1].wet.gain)[1], 1);
});

test('stopSong：伴奏淡出、兩組聲音靜音', async () => {
  const { ctx, engine } = makeEngine();
  await engine.load();
  engine.startSong(0);
  engine.update(players(), tracks, 1.5, 0.016);
  ctx.currentTime = 10;
  engine.stopSong();
  const [source] = accompanimentSources(ctx);
  const gain = source.connections[0];
  assert.deepEqual(last(gain.gain), ['linearRampToValueAtTime', 0, 10.3]);
  assert.deepEqual(source.stopped.at(-1), [10.3]);
  for (const voice of engine.voices) assert.equal(last(voice.out.gain)[1], 0);
});

test('播放測試聲：兩個樂器最低音、吹滿、後半段破音，播 soundTestSeconds 秒後安靜', async () => {
  const { ctx, engine } = makeEngine();
  await engine.load();
  ctx.currentTime = 2;
  engine.playTest();
  const end = 2 + CONFIG.soundTestSeconds;
  const half = 2 + CONFIG.soundTestSeconds / 2;
  engine.voices.forEach((voice, i) => {
    const preset = engine.instruments[i];
    assert.ok(voice.osc.frequency.calls.some(c => near(c[1], pitchToFrequency(0, preset.octave))));
    // 吹氣 100（麥克風吹滿，最大聲）
    assert.ok(voice.out.gain.calls.some(c => near(c[1], preset.volume) && c[2] === 2));
    // 後半段破音（破音的低頻比正常聲音多，最容易被麥克風當成吹氣）
    assert.ok(voice.wet.gain.calls.some(c => c[1] === 1 && c[2] === half));
    assert.ok(voice.out.gain.calls.some(c => c[1] === 0 && c[2] === end));
  });
  // 伴奏從第一個和弦開始（跳過預備拍：預備拍是高音，測不到低頻）
  const [source] = accompanimentSources(ctx);
  assert.deepEqual(source.started[0], [2, CONFIG.leadIn]);
  assert.deepEqual(source.stopped[0], [end]);
});

test('連按兩次測試聲不會疊兩份伴奏', async () => {
  const { ctx, engine } = makeEngine();
  await engine.load();
  engine.playTest();
  engine.playTest();
  const [first, second] = accompanimentSources(ctx);
  assert.ok(first.stopped.length >= 2);  // 本來排好的結束時間，加上被第二次停掉
  assert.ok(second);
});
