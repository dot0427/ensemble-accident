// 麥克風設定流程（src/input/micSetup.js）的測試。執行：node --test tests/
// 麥克風換成假的（tests/micFakes.js），測試直接改每支的音量來模擬「安靜」「吹氣」。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { MicSetupFlow } from '../src/input/micSetup.js';
import { SAME_DEVICE_MESSAGE } from '../src/input/mic.js';
import { deferred, fakeMedia, fakeChannels, namedError } from './micFakes.js';

const threeMics = [
  { kind: 'audioinput', deviceId: 'a', label: 'Mic A' },
  { kind: 'audioinput', deviceId: 'b', label: 'Mic B' },
  { kind: 'audioinput', deviceId: 'c', label: 'Mic C' },
];

/** 建立設定流程；setDb(id, dB) 改某一支麥克風的音量 */
function makeFlow({ devices = threeMics, ...mediaOptions } = {}) {
  const media = fakeMedia({ devices, ...mediaOptions });
  const { channels, createChannel } = fakeChannels(-70);
  const flow = new MicSetupFlow({ config: CONFIG, deps: { mediaDevices: media, createChannel } });
  const setDb = (id, db) => {
    channels.find(c => c.stream.getAudioTracks()[0].getSettings().deviceId === id).db = db;
  };
  return { flow, media, channels, setDb };
}

/** 從 from 到 to 秒，每 0.05 秒呼叫一次 update（用整數幀號算時間，避免浮點誤差累加） */
function tick(flow, from, to) {
  for (let i = Math.round(from / 0.05); i <= Math.round(to / 0.05); i++) flow.update(i * 0.05);
}

/** 跑到第 ② 步：量底噪 2 秒（全部 -70 → 門檻 -55；-80 的話會被 micMinThreshold 拉到 -60） */
async function toAssign1(options) {
  const made = makeFlow(options);
  await made.flow.begin();
  tick(made.flow, 0, 2);
  return made;
}

test('完整流程：量底噪 2 秒 → 吹 b 成為 1P → 吹 a 成為 2P → test', async () => {
  const { flow, setDb } = makeFlow();
  await flow.begin();
  assert.equal(flow.step, 'calibrate');
  tick(flow, 0, 2);
  assert.equal(flow.step, 'assign1');

  setDb('b', -40);
  tick(flow, 2.05, 2.4);
  assert.equal(flow.step, 'assign2');
  assert.equal(flow.assigned[0].deviceId, 'b');
  assert.equal(flow.assigned[0].weak, false);

  setDb('b', -70);
  setDb('a', -40);
  tick(flow, 2.45, 2.8);
  assert.equal(flow.step, 'test');
  assert.deepEqual(flow.result(), { version: 1, players: [
    { deviceId: 'b', label: 'Mic B', floorDb: -70, thresholdDb: -55 },
    { deviceId: 'a', label: 'Mic A', floorDb: -70, thresholdDb: -55 },
  ] });
  // 第 ④ 步只顯示分配好的兩支，1P 在前
  assert.deepEqual(flow.levels().map(l => [l.deviceId, l.player, l.thresholdDb]), [['b', 0, -55], ['a', 1, -55]]);
});

test('量底噪時 levels() 列出全部麥克風、還沒有門檻；update 讀到的音量就是 levels() 的值', async () => {
  const { flow, setDb } = makeFlow();
  await flow.begin();
  setDb('c', -77);
  flow.update(0);
  const levels = flow.levels();
  assert.deepEqual(levels.map(l => [l.deviceId, l.label, l.db, l.thresholdDb, l.player]), [
    ['a', 'Mic A', -70, null, null], ['b', 'Mic B', -70, null, null], ['c', 'Mic C', -77, null, null],
  ]);
});

test('第 ③ 步吹 1P 那支（b）不會被分配成 2P', async () => {
  const { flow, setDb } = await toAssign1();
  setDb('b', -40);
  tick(flow, 2.05, 2.4);
  assert.equal(flow.step, 'assign2');
  tick(flow, 2.45, 4);
  assert.equal(flow.step, 'assign2');
  assert.equal(flow.assigned[1], null);
});

test('試吹太小聲：比門檻只高 3 dB → assigned[0].weak 是 true，照樣進下一步', async () => {
  const { flow, setDb } = await toAssign1();
  setDb('b', -52);
  tick(flow, 2.05, 2.4);
  assert.equal(flow.step, 'assign2');
  assert.equal(flow.assigned[0].weak, true);
});

test('只有一支麥克風 → step error，error 是「只找到 1 支麥克風，請再插一支後按重來」', async () => {
  const { flow, media } = makeFlow({ devices: threeMics.slice(0, 1) });
  await flow.begin();
  assert.equal(flow.step, 'error');
  assert.equal(flow.error, '只找到 1 支麥克風，請再插一支後按重來');
  assert.ok(media.tracks.every(t => t.stopped));
});

test('兩支的實際 deviceId 相同 → step error，訊息含 SAME_DEVICE_MESSAGE，串流都被關掉', async () => {
  const { flow, media } = makeFlow({ devices: threeMics.slice(0, 2), actualIds: { a: 'x', b: 'x' } });
  await flow.begin();
  assert.equal(flow.step, 'error');
  assert.equal(flow.error, SAME_DEVICE_MESSAGE + '，請換一個 USB 插孔或換一支麥克風');
  assert.ok(media.tracks.every(t => t.stopped));
});

test('權限被拒 → step error，error 是「麥克風權限被拒絕」', async () => {
  const { flow } = makeFlow({ fail: () => namedError('NotAllowedError') });
  await flow.begin();
  assert.equal(flow.step, 'error');
  assert.equal(flow.error, '麥克風權限被拒絕');
});

test('begin 等待中 close，之後開好的串流全部被關掉、step 是 idle', async () => {
  const gate = deferred();
  const { flow, media } = makeFlow({ gate: gate.promise });
  const beginning = flow.begin();
  flow.close();
  gate.resolve();
  await beginning;
  assert.equal(flow.step, 'idle');
  assert.ok(media.tracks.every(t => t.stopped));
});

test('begin 兩次（第一次還在開）→ 只有第二次的串流沒被關掉', async () => {
  const gate = deferred();
  const { flow, media } = makeFlow({ gate: gate.promise });
  const first = flow.begin();
  const second = flow.begin();
  gate.resolve();
  await Promise.all([first, second]);
  assert.equal(flow.step, 'calibrate');
  assert.equal(flow.levels().length, 3);
  assert.equal(media.tracks.filter(t => !t.stopped).length, 3);
});

test('close() 關掉所有已開的麥克風', async () => {
  const { flow, media, channels } = await toAssign1();
  flow.close();
  assert.equal(flow.step, 'idle');
  assert.ok(media.tracks.every(t => t.stopped));
  assert.ok(channels.every(c => c.closed));
});

test('重來（begin）會重新量底噪：舊的分配清掉', async () => {
  const { flow, setDb } = await toAssign1();
  setDb('b', -40);
  tick(flow, 2.05, 2.4);
  await flow.begin();
  assert.equal(flow.step, 'calibrate');
  assert.deepEqual(flow.assigned, [null, null]);
});

// 現場電腦可能還有其他麥克風（筆電內建、攝影機的麥克風、虛擬裝置），被別的程式獨佔時打不開
const busy = id => ({ audio }) => (audio?.deviceId?.exact === id ? namedError('NotReadableError') : null);

test('三支裡有一支打不開 → 跳過它，用另外兩支繼續設定', async () => {
  const { flow } = makeFlow({ fail: busy('c') });
  await flow.begin();
  assert.equal(flow.step, 'calibrate');
  assert.deepEqual(flow.levels().map(l => l.deviceId), ['a', 'b']);
});

test('打開的不到兩支 → step error，顯示打不開的原因，已開的串流都被關掉', async () => {
  const { flow, media } = makeFlow({ fail: ({ audio }) => (audio?.deviceId?.exact === 'a' ? null : namedError('NotReadableError')) });
  await flow.begin();
  assert.equal(flow.step, 'error');
  assert.match(flow.error, /佔用/);
  assert.ok(media.tracks.every(t => t.stopped));
});
