// 吹氣的純計算（src/input/breath.js）的測試。執行：node --test tests/
// 只用假的波形、假的 dB 數字、假時間，不需要麥克風。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import {
  rmsDb, floorFromLevels, thresholdFromFloor, breathFromDb, isWeakBlow, filterRealMics,
  BlowDetector, MIC_SETUP_KEY, parseMicSetup, loadMicSetup, saveMicSetup,
} from '../src/input/breath.js';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

test('rmsDb：振幅 1 的方波 0 dB、振幅 0.1 是 -20 dB、全 0 是 -100', () => {
  assert.ok(near(rmsDb([1, -1, 1, -1]), 0));
  assert.ok(near(rmsDb([0.1, -0.1, 0.1, -0.1]), -20));
  assert.equal(rmsDb(new Float32Array(8)), -100);
});

test('floorFromLevels：1～100 取第 90 百分位 → 90；只有一個值就是那個值；不改動原陣列', () => {
  const values = Array.from({ length: 100 }, (_, i) => 100 - i); // 100, 99, …, 1
  assert.equal(floorFromLevels(values), 90);
  assert.equal(values[0], 100);
  assert.equal(floorFromLevels([-70]), -70);
});

test('thresholdFromFloor：底噪 -72 → -57；底噪 -100 → -60（不低於 micMinThreshold）', () => {
  assert.equal(thresholdFromFloor(-72, CONFIG), -57);
  assert.equal(thresholdFromFloor(-100, CONFIG), -60);
});

test('breathFromDb：門檻 50、高 20 dB 100、高 40 dB 仍 100、低 20 dB 0', () => {
  assert.equal(breathFromDb(-57, -57, CONFIG), 50);
  assert.equal(breathFromDb(-37, -57, CONFIG), 100);
  assert.equal(breathFromDb(-17, -57, CONFIG), 100);
  assert.equal(breathFromDb(-77, -57, CONFIG), 0);
});

test('isWeakBlow：比門檻高 3 dB 太小聲、高 10 dB 不會', () => {
  assert.equal(isWeakBlow(-54, -57, CONFIG), true);
  assert.equal(isWeakBlow(-47, -57, CONFIG), false);
});

test('filterRealMics：去掉 default、communications 和非麥克風；只剩捷徑時用原清單', () => {
  const devices = [
    { kind: 'audioinput', deviceId: 'default', label: '預設 - USB Mic' },
    { kind: 'audioinput', deviceId: 'communications', label: '通訊 - USB Mic' },
    { kind: 'audioinput', deviceId: 'a', label: 'USB Mic' },
    { kind: 'videoinput', deviceId: 'cam', label: 'Webcam' },
  ];
  assert.deepEqual(filterRealMics(devices), [{ deviceId: 'a', label: 'USB Mic' }]);
  assert.deepEqual(filterRealMics(devices.slice(0, 1)), [{ deviceId: 'default', label: '預設 - USB Mic' }]);
});

// BlowDetector：A、B 兩支，底噪 -70、門檻 -55；每 0.05 秒 update 一次
const candidates = [
  { deviceId: 'A', floorDb: -70, thresholdDb: -55 },
  { deviceId: 'B', floorDb: -70, thresholdDb: -55 },
];
/** frames: [{ t, A, B }]，依序 update，回傳最後一個非 null 的結果 */
function feed(detector, frames) {
  let result = null;
  for (const { t, ...levels } of frames) result = detector.update(levels, t) ?? result;
  return result;
}
/** 從 from 到 to 秒，每 0.05 秒一幀，音量都是 levels */
const span = (from, to, levels) => {
  const frames = [];
  for (let t = from; t <= to + 1e-9; t += 0.05) frames.push({ t, ...levels });
  return frames;
};

test('BlowDetector：只有 A 超過門檻並持續 0.35 秒 → A，peakDb 是期間最大值', () => {
  const d = new BlowDetector({ candidates, config: CONFIG });
  const frames = span(0, 0.35, { A: -40, B: -68 });
  frames[2].A = -35;
  assert.deepEqual(feed(d, frames), { deviceId: 'A', peakDb: -35 });
});

test('BlowDetector：A 只持續 0.2 秒 → 還沒有結果', () => {
  const d = new BlowDetector({ candidates, config: CONFIG });
  assert.equal(feed(d, span(0, 0.2, { A: -40, B: -68 })), null);
});

test('BlowDetector：A、B 都超過門檻，A 上升量比較大 → A', () => {
  const d = new BlowDetector({ candidates, config: CONFIG });
  assert.equal(feed(d, span(0, 0.35, { A: -35, B: -50 })).deviceId, 'A');
});

test('BlowDetector：吹到一半中斷，計時重新起算', () => {
  const d = new BlowDetector({ candidates, config: CONFIG });
  const frames = [...span(0, 0.2, { A: -40 }), { t: 0.25, A: -70 }, ...span(0.3, 0.5, { A: -40 })];
  assert.equal(feed(d, frames), null);                   // 0.3～0.5 只有 0.2 秒
  assert.equal(d.update({ A: -40 }, 0.6).deviceId, 'A'); // 0.3～0.6 滿 0.3 秒
});

test('BlowDetector：候選只有 B 時，吹 A 不會有結果（第 ③ 步排除 1P 那支）', () => {
  const d = new BlowDetector({ candidates: [candidates[1]], config: CONFIG });
  assert.equal(feed(d, span(0, 0.5, { A: -30, B: -68 })), null);
});

const goodSetup = { version: 1, players: [
  { deviceId: 'a', label: 'USB Mic', floorDb: -72.5, thresholdDb: -57.5 },
  { deviceId: 'b', label: 'USB Mic', floorDb: -70.1, thresholdDb: -55.1 },
] };

test('存檔：寫進去讀得回來', () => {
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.equal(saveMicSetup(storage, goodSetup), true);
  assert.deepEqual(loadMicSetup(storage), goodSetup);
  assert.equal(MIC_SETUP_KEY, 'ensemble.mics');
});

test('parseMicSetup：null、壞掉的 JSON、version 2、少一位、deviceId 空字串、thresholdDb 不是數字 → null', () => {
  assert.equal(parseMicSetup(null), null);
  assert.equal(parseMicSetup('{oops'), null);
  assert.equal(parseMicSetup(JSON.stringify({ ...goodSetup, version: 2 })), null);
  assert.equal(parseMicSetup(JSON.stringify({ ...goodSetup, players: goodSetup.players.slice(0, 1) })), null);
  const bad = patch => JSON.stringify({ ...goodSetup, players: [{ ...goodSetup.players[0], ...patch }, goodSetup.players[1]] });
  assert.equal(parseMicSetup(bad({ deviceId: '' })), null);
  assert.equal(parseMicSetup(bad({ thresholdDb: 'x' })), null);
});

test('localStorage 丟例外時：讀回傳 null、寫回傳 false，不會讓程式壞掉', () => {
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(loadMicSetup(broken), null);
  assert.equal(saveMicSetup(broken, goodSetup), false);
});
