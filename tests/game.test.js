// 遊戲流程（src/game/game.js）和聲音的接線測試。執行：node --test tests/
// AudioContext 用假的（tests/audioFakes.js），聲音總管也用假的（只記錄被呼叫了什麼）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeAudioContext } from './audioFakes.js';
import { CONFIG } from '../src/game/config.js';
import { TWINKLE } from '../src/game/chart.js';
import { Player } from '../src/game/player.js';
import { Game } from '../src/game/game.js';
import { getAudioContext } from '../src/audio/context.js';

globalThis.AudioContext = FakeAudioContext;
globalThis.requestAnimationFrame = () => 0;
const audioCtx = getAudioContext();

const near = (a, b) => Math.abs(a - b) < 1e-9;

/** 什麼都不畫的假 canvas（每個方法都是空的，measureText 回傳寬度 0） */
const fakeCanvas = {
  clientWidth: 1600,
  clientHeight: 900,
  getContext: () => new Proxy({}, { get: () => () => ({ width: 0 }) }),
};

/** 假的聲音總管：記錄每個方法的呼叫 */
function fakeAudio() {
  return {
    loaded: false,
    calls: { startSong: [], update: [], stopSong: [] },
    async load() { await null; this.loaded = true; },
    startSong(...args) { this.calls.startSong.push({ args, loaded: this.loaded }); },
    update(...args) { this.calls.update.push(args); },
    stopSong(...args) { this.calls.stopSong.push(args); },
  };
}

function makeGame(audio) {
  const input = { read: () => ({ breath: 0, pitch: 0.5, active: true }) };
  const players = [new Player(0, input), new Player(1, input)];
  const finished = [];
  const game = new Game({
    canvas: fakeCanvas, chart: TWINKLE, config: CONFIG, players, onFinish: rates => finished.push(rates), audio,
  });
  return { game, finished };
}

test('start 等伴奏載入完，再把伴奏排在現在 + 0.1 秒', async () => {
  audioCtx.currentTime = 10;
  const audio = fakeAudio();
  const { game } = makeGame(audio);
  await game.start();
  const [call] = audio.calls.startSong;
  assert.equal(call.loaded, true);
  assert.ok(near(call.args[0], 10.1));
  assert.ok(near(game.songTime(), -0.1 - CONFIG.leadIn));
});

test('每一幀都更新聲音（玩家、題目曲線、歌曲時間、和上一幀差幾秒）', async () => {
  audioCtx.currentTime = 10;
  const audio = fakeAudio();
  const { game } = makeGame(audio);
  await game.start();
  audioCtx.currentTime = 11;
  game.frame();
  const [players, tracks, t, dt] = audio.calls.update[0];
  assert.equal(players, game.players);
  assert.equal(tracks, game.tracksByPlayer);
  assert.ok(near(t, game.songTime()));
  assert.ok(near(dt, 1));
});

test('歌曲結束時伴奏停止、進結算：每位玩家帶著命中率、最高 Combo、四種判定次數（加起來是 42）', async () => {
  audioCtx.currentTime = 10;
  const audio = fakeAudio();
  const { game, finished } = makeGame(audio);
  await game.start();
  // 每 1/60 秒跑一幀直到結束（玩家一直不吹 → 每個音都是 MISS）
  const end = 10.1 + CONFIG.leadIn + game.duration + CONFIG.endPadding + 0.1;
  for (let k = 1; finished.length === 0 && 10 + k / 60 < end + 1; k++) {
    audioCtx.currentTime = 10 + k / 60;
    game.frame();
  }
  assert.equal(audio.calls.stopSong.length, 1);
  assert.equal(finished.length, 1);
  const results = finished[0];
  assert.equal(results.length, 2);
  for (const r of results) {
    assert.equal(r.rate, 0);
    assert.equal(r.maxCombo, 0);
    const { perfect, good, bad, miss } = r.counts;
    assert.equal(perfect + good + bad + miss, 42);
    assert.equal(miss, 42);
  }
});

test('沒有聲音總管也能玩', async () => {
  audioCtx.currentTime = 10;
  const { game } = makeGame(undefined);
  await game.start();
  audioCtx.currentTime = 11;
  assert.doesNotThrow(() => game.frame());
});

test('伴奏一直載入不完：最多等 accompanimentMaxWait 秒就開始（這局沒有伴奏，不會卡在空白畫面）', async () => {
  audioCtx.currentTime = 10;
  const audio = fakeAudio();
  audio.load = () => new Promise(() => {});  // 永遠載入不完（例如網路卡住）
  const input = { read: () => ({ breath: 0, pitch: 0.5, active: true }) };
  const game = new Game({
    canvas: fakeCanvas, chart: TWINKLE, config: { ...CONFIG, accompanimentMaxWait: 0.05 },
    players: [new Player(0, input), new Player(1, input)], onFinish() {}, audio,
  });
  await game.start();
  assert.equal(audio.calls.startSong.length, 1);
});

test('再玩一次：表情回到一般臉', async () => {
  audioCtx.currentTime = 10;
  const { game } = makeGame(fakeAudio());
  await game.start();
  game.faceStates[0].update({ grade: 'perfect', time: 0, noteIndex: 0, combo: 1 }, 0);
  await game.start();
  assert.equal(game.faceStates[0].update(null, 0), 'normal');
});
