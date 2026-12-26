// 開麥克風、MicInput、MicManager（src/input/mic.js）和共用 AudioContext 的測試。執行：node --test tests/
// 麥克風和分析節點都換成假的（tests/micFakes.js），所以可以在 Node 測「流程」：
// 用存檔開麥克風、找不到裝置、兩支其實是同一支、中途被拔掉、開到一半被取消。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { getAudioContext } from '../src/audio/context.js';
import {
  micConstraints, micErrorMessage, SAME_DEVICE_MESSAGE, listMics, openMics, MicInput, MicManager,
} from '../src/input/mic.js';
import { deferred, fakeMedia, fakeChannels, namedError } from './micFakes.js';

const setup = { version: 1, players: [
  { deviceId: 'a', label: 'Mic A', floorDb: -72, thresholdDb: -57 },
  { deviceId: 'b', label: 'Mic B', floorDb: -70, thresholdDb: -55 },
] };

/** 建立 MicManager 和它用到的假物件；errors 記錄 onError 收到的訊息 */
function makeManager(mediaOptions = {}) {
  const media = fakeMedia(mediaOptions);
  const { channels, createChannel } = fakeChannels(-80);
  const inputs = [new MicInput({ config: CONFIG }), new MicInput({ config: CONFIG })];
  const errors = [];
  const manager = new MicManager({
    inputs, config: CONFIG, onError: m => errors.push(m), deps: { mediaDevices: media, createChannel },
  });
  return { manager, media, channels, inputs, errors };
}

test('getAudioContext：呼叫兩次是同一個', () => {
  globalThis.AudioContext = class { constructor() { this.state = 'suspended'; } };
  assert.equal(getAudioContext(), getAudioContext());
});

test('micConstraints：指定 deviceId（exact），關掉回音消除、降噪、自動增益', () => {
  assert.deepEqual(micConstraints('a'), { audio: { deviceId: { exact: 'a' },
    echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false });
});

test('MicInput：沒有 channel 時 breath 0；channel 讀到 -100（例如 AudioContext 還沒開始跑）時 breath 0', () => {
  const input = new MicInput({ config: CONFIG });
  assert.deepEqual(input.read(), { breath: 0, pitch: 0.5, active: true });
  input.attach({ readDb: () => -100, close() {} }, -57);
  assert.equal(input.read().breath, 0);
  input.detach();
  assert.equal(input.read().breath, 0);
});

test('MicManager：用存檔開兩支 → ready、labels、read() 依音量回傳 breath', async () => {
  const { manager, media, channels, inputs, errors } = makeManager();
  await manager.start(setup);
  assert.equal(manager.status.state, 'ready');
  assert.deepEqual(manager.status.labels, ['Mic A', 'Mic B']);
  assert.deepEqual(media.calls, [micConstraints('a'), micConstraints('b')]);
  channels[0].db = -37; // 1P 比門檻 -57 高 20 dB
  assert.equal(inputs[0].read().breath, 100);
  assert.equal(inputs[1].read().breath, 0); // 2P -80，比門檻 -55 低 25 dB
  assert.deepEqual(errors, []);
});

test('MicManager：其中一支 NotFoundError → error、onError 呼叫一次、已開的那支被關掉', async () => {
  const { manager, media, errors } = makeManager({
    fail: c => (c.audio.deviceId.exact === 'b' ? namedError('NotFoundError') : null),
  });
  await manager.start(setup);
  assert.equal(manager.status.state, 'error');
  assert.deepEqual(errors, ['找不到設定的麥克風，請按「設定麥克風」重新設定']);
  assert.equal(media.tracks.length, 1);
  assert.equal(media.tracks[0].stopped, true);
});

test('MicManager：兩支的實際 deviceId 相同 → error、訊息是 SAME_DEVICE_MESSAGE、兩支串流都被關掉', async () => {
  const { manager, media, errors } = makeManager({ actualIds: { a: 'same', b: 'same' } });
  await manager.start(setup);
  assert.equal(manager.status.state, 'error');
  assert.deepEqual(errors, [SAME_DEVICE_MESSAGE]);
  assert.equal(media.tracks.length, 2);
  assert.ok(media.tracks.every(t => t.stopped));
});

test('MicManager：track 觸發 ended → error「麥克風中斷」、onError 只呼叫一次、兩支都被關掉、breath 變 0', async () => {
  const { manager, media, channels, inputs, errors } = makeManager();
  await manager.start(setup);
  channels[0].db = -37;
  media.tracks[0].fire('ended');
  media.tracks[1].fire('ended'); // 另一支再 ended 也不會再叫一次
  assert.equal(manager.status.state, 'error');
  assert.deepEqual(errors, ['麥克風中斷']);
  assert.ok(media.tracks.every(t => t.stopped));
  assert.ok(channels.every(c => c.closed));
  assert.equal(inputs[0].read().breath, 0);
});

test('MicManager：開啟中呼叫 stop，之後才開好的串流被關掉、state 是 idle、onError 沒被呼叫', async () => {
  const gate = deferred();
  const { manager, media, inputs, errors } = makeManager({ gate: gate.promise });
  const starting = manager.start(setup);
  manager.stop();
  gate.resolve();
  await starting;
  assert.equal(manager.status.state, 'idle');
  assert.deepEqual(errors, []);
  assert.ok(media.tracks.length > 0);
  assert.ok(media.tracks.every(t => t.stopped));
  assert.equal(inputs[0].channel, null);
});

test('MicManager：start 兩次（第一次還在開）→ 只有第二次的兩支串流沒被關掉', async () => {
  const gate = deferred();
  const { manager, media, channels, inputs } = makeManager({ gate: gate.promise });
  const first = manager.start(setup);
  const second = manager.start(setup);
  gate.resolve();
  await Promise.all([first, second]);
  assert.equal(manager.status.state, 'ready');
  assert.equal(media.tracks.length, 4);
  assert.equal(media.tracks.filter(t => !t.stopped).length, 2);
  // 玩家接上的分析節點都是還開著的
  assert.ok(inputs.every(input => channels.includes(input.channel) && !input.channel.closed));
});

test('openMics：第二支丟錯時，第一支的串流被關掉，丟出原本的錯誤', async () => {
  const media = fakeMedia({ fail: c => (c.audio.deviceId.exact === 'b' ? namedError('NotReadableError') : null) });
  const { channels, createChannel } = fakeChannels();
  await assert.rejects(
    openMics({ mediaDevices: media, createChannel }, [{ deviceId: 'a', label: 'A' }, { deviceId: 'b', label: 'B' }]),
    { name: 'NotReadableError' },
  );
  assert.equal(media.tracks[0].stopped, true);
  assert.ok(channels.every(c => c.closed));
});

test('openMics：實際 deviceId 重複的只留第一個，其餘的串流馬上關掉', async () => {
  const media = fakeMedia({ actualIds: { a: 'x', b: 'x', c: 'y' } });
  const { createChannel } = fakeChannels();
  const mics = await openMics({ mediaDevices: media, createChannel },
    [{ deviceId: 'a', label: 'A' }, { deviceId: 'b', label: 'B' }, { deviceId: 'c', label: 'C' }]);
  assert.deepEqual(mics.map(m => [m.deviceId, m.label, m.actualId]), [['a', 'A', 'x'], ['c', 'C', 'y']]);
  assert.deepEqual(media.tracks.map(t => t.stopped), [false, true, false]);
});

test('listMics：先取得權限並關掉那個串流，再回傳 filterRealMics 的結果', async () => {
  const media = fakeMedia({ devices: [
    { kind: 'audioinput', deviceId: 'default', label: '預設' },
    { kind: 'audioinput', deviceId: 'a', label: 'Mic A' },
    { kind: 'audioinput', deviceId: 'b', label: 'Mic B' },
  ] });
  assert.deepEqual(await listMics(media), [{ deviceId: 'a', label: 'Mic A' }, { deviceId: 'b', label: 'Mic B' }]);
  assert.deepEqual(media.calls, [{ audio: true }]);
  assert.equal(media.tracks[0].stopped, true);
});

test('micErrorMessage：NotAllowedError、OverconstrainedError、NotReadableError、其他', () => {
  assert.equal(micErrorMessage({ name: 'NotAllowedError' }), '麥克風權限被拒絕');
  assert.equal(micErrorMessage({ name: 'OverconstrainedError' }), '找不到設定的麥克風，請按「設定麥克風」重新設定');
  assert.equal(micErrorMessage({ name: 'NotReadableError' }), '麥克風被其他程式佔用');
  assert.equal(micErrorMessage({ name: 'X', message: '怪事' }), '怪事');
});
