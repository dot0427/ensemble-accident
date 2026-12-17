// 攝影機與偵測迴圈（src/input/handTracker.js）的測試。執行：node --test tests/
// 攝影機、<video>、MediaPipe 都換成假的物件（透過 deps 傳進去），所以可以在 Node 測「流程」：
// 啟動、重複啟動、載入中取消、權限被拒、攝影機中斷、偵測出錯、換攝影機。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/game/config.js';
import { GestureInput } from '../src/input/gesture.js';
import { HandTracker } from '../src/input/handTracker.js';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

/** 可以由測試決定何時完成的 Promise */
function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

/** 假的攝影機軌道：記錄有沒有被關掉，也可以手動觸發 ended 事件 */
function fakeTrack() {
  return {
    stopped: false,
    listeners: {},
    stop() { this.stopped = true; },
    addEventListener(type, cb) { this.listeners[type] = cb; },
    removeEventListener(type) { delete this.listeners[type]; },
  };
}

/**
 * 假的 navigator.mediaDevices。
 * @param fail 依 getUserMedia 的參數決定要不要丟錯（回傳錯誤物件或 null）
 * @param gate 有給的話，getUserMedia 會等它完成才回傳（用來測「開攝影機途中被取消」）
 */
function fakeMedia({ fail = () => null, devices = [], gate = null } = {}) {
  const media = {
    calls: [],
    tracks: [],
    async getUserMedia(constraints) {
      media.calls.push(constraints);
      if (gate) await gate;
      const err = fail(constraints);
      if (err) throw err;
      const track = fakeTrack();
      media.tracks.push(track);
      return { getTracks: () => [track], getVideoTracks: () => [track] };
    },
    async enumerateDevices() { return devices; },
  };
  return media;
}

/** 假的 <video>：requestVideoFrameCallback 先記下來，測試呼叫 tick() 才執行（模擬攝影機送來一張新畫面） */
function fakeVideo() {
  const video = {
    srcObject: null,
    videoWidth: 640,
    videoHeight: 480,
    callbacks: new Map(),
    nextId: 1,
    async play() {},
    requestVideoFrameCallback(cb) {
      const id = video.nextId++;
      video.callbacks.set(id, cb);
      return id;
    },
    cancelVideoFrameCallback(id) { video.callbacks.delete(id); },
    tick(metadata = {}) {
      const cbs = [...video.callbacks.values()];
      video.callbacks.clear();
      cbs.forEach(cb => cb(0, metadata));
    },
  };
  return video;
}

/** 假的 MediaPipe：detect 決定每次偵測的結果（也可以丟錯）；gate 有給時，載入要等它完成 */
function fakeModel(detect = () => ({ landmarks: [] }), gate = null) {
  const model = {
    created: 0,
    numHands: null,
    async createLandmarker(numHands) {
      model.created++;
      model.numHands = numHands;
      if (gate) await gate;
      return { landmarker: { detectForVideo: detect }, delegate: 'GPU' };
    },
  };
  return model;
}

/** 造一隻手的 landmark（原始未翻轉座標）：拇指尖和食指尖都在 (x, y)，所以是捏住的 */
function pinchingHandAt(x, y) {
  const lm = Array.from({ length: 21 }, () => ({ x, y, z: 0 }));
  lm[0] = { x, y: y + 0.2, z: 0 }; // 手腕在下面
  lm[9] = { x, y: y + 0.1, z: 0 }; // 中指根部
  return lm;
}

const deviceError = name => Object.assign(new Error(name), { name });

/** 組一個測試用的 tracker */
function setup({ media = fakeMedia(), model = fakeModel(), clock = { t: 1000 } } = {}) {
  const now = () => clock.t;
  const inputs = [new GestureInput({ config: CONFIG, now }), new GestureInput({ config: CONFIG, now })];
  const errors = [];
  const video = fakeVideo();
  const tracker = new HandTracker({
    inputs,
    config: CONFIG,
    onError: msg => errors.push(msg),
    deps: { mediaDevices: media, createLandmarker: model.createLandmarker, video, now },
  });
  return { tracker, inputs, errors, video, media, model, clock };
}

test('start：開攝影機、狀態變 ready、記錄 GPU，不要求音訊', async () => {
  const { tracker, media, model } = setup();
  await tracker.start();
  assert.equal(tracker.status.state, 'ready');
  assert.equal(tracker.status.delegate, 'GPU');
  assert.equal(media.calls.length, 1);
  assert.equal(media.calls[0].audio, false);
  assert.equal(model.numHands, CONFIG.gestureNumHands);
});

test('每次偵測把各區選中的手交給對應玩家', async () => {
  // 原始 x=0.8 的手翻轉後是 0.2 → 1P；原始 x=0.2 → 2P
  const model = fakeModel(() => ({ landmarks: [pinchingHandAt(0.8, 0.5), pinchingHandAt(0.2, 0.5)] }));
  const { tracker, inputs, video } = setup({ model });
  await tracker.start();
  video.tick();
  assert.ok(near(inputs[0].hand.x, 0.2));
  assert.ok(near(inputs[1].hand.x, 0.8));
  assert.deepEqual(tracker.hands.map(h => h.owner), [0, 1]);
});

test('沒有手時兩位玩家都收到 null', async () => {
  let landmarks = [pinchingHandAt(0.8, 0.5), pinchingHandAt(0.2, 0.5)];
  const model = fakeModel(() => ({ landmarks }));
  const { tracker, inputs, video } = setup({ model });
  await tracker.start();
  video.tick();
  landmarks = [];
  video.tick();
  assert.equal(inputs[0].hand, null);
  assert.equal(inputs[1].hand, null);
  assert.deepEqual(tracker.hands, []);
});

test('start 兩次：舊串流被關掉，只有一個迴圈', async () => {
  const { tracker, media, video } = setup();
  await tracker.start();
  await tracker.start();
  assert.equal(media.tracks[0].stopped, true);
  assert.equal(media.tracks[1].stopped, false);
  assert.equal(video.callbacks.size, 1);
});

test('模型載入中呼叫 stop：載入完成後不留串流、不開迴圈', async () => {
  const gate = deferred();
  const { tracker, media, video } = setup({ model: fakeModel(undefined, gate.promise) });
  const starting = tracker.start();
  tracker.stop();
  gate.resolve();
  await starting;
  assert.ok(media.tracks.every(t => t.stopped));
  assert.equal(tracker.status.state, 'idle');
  assert.equal(video.callbacks.size, 0);
});

test('開攝影機途中呼叫 stop：拿到的串流立刻被關掉', async () => {
  const gate = deferred();
  const { tracker, media, video } = setup({ media: fakeMedia({ gate: gate.promise }) });
  const starting = tracker.start();
  await new Promise(r => setTimeout(r, 0)); // 讓 start 走到 getUserMedia
  tracker.stop();
  gate.resolve();
  await starting;
  assert.equal(media.tracks.length, 1);
  assert.equal(media.tracks[0].stopped, true);
  assert.equal(tracker.status.state, 'idle');
  assert.equal(video.callbacks.size, 0);
});

test('權限被拒：state error、onError 收到「攝影機權限被拒絕」一次', async () => {
  const { tracker, errors } = setup({ media: fakeMedia({ fail: () => deviceError('NotAllowedError') }) });
  await tracker.start();
  assert.equal(tracker.status.state, 'error');
  assert.deepEqual(errors, ['攝影機權限被拒絕']);
});

test('記住的攝影機不存在（OverconstrainedError）→ 改用預設攝影機，不算錯', async () => {
  const media = fakeMedia({ fail: c => (c.video.deviceId ? deviceError('OverconstrainedError') : null) });
  const { tracker, errors } = setup({ media });
  await tracker.start('gone');
  assert.equal(tracker.status.state, 'ready');
  assert.deepEqual(errors, []);
  assert.equal(media.calls.length, 2);
  assert.equal(media.calls[1].video.deviceId, undefined);
});

test('攝影機中斷（track ended）：state error、onError 收到「攝影機中斷」只一次', async () => {
  const { tracker, errors, media, video } = setup();
  await tracker.start();
  const ended = media.tracks[0].listeners.ended;
  ended();
  ended();
  assert.equal(tracker.status.state, 'error');
  assert.deepEqual(errors, ['攝影機中斷']);
  assert.equal(video.callbacks.size, 0);
});

test('MediaPipe 每幀丟錯：迴圈繼續、只記錄一次、state 仍 ready、status.error 有訊息', async () => {
  const model = fakeModel(() => { throw new Error('GPU 壞了'); });
  const { tracker, video, errors } = setup({ model });
  await tracker.start();
  const original = console.error;
  let logged = 0;
  console.error = () => { logged++; };
  try {
    for (let i = 0; i < 3; i++) {
      video.tick();
      assert.equal(video.callbacks.size, 1); // 每次都重新登記下一張畫面
    }
  } finally {
    console.error = original;
  }
  assert.equal(logged, 1);
  assert.equal(tracker.status.state, 'ready');
  assert.ok(tracker.status.error.includes('GPU 壞了'));
  assert.deepEqual(errors, []);
});

test('captureTime 存在時算延遲，不存在時 latencyMs 為 null', async () => {
  const { tracker, video, clock } = setup();
  await tracker.start();
  clock.t = 5000;
  video.tick({ captureTime: 4955 });
  assert.equal(tracker.status.latencyMs, 45);
  video.tick({});
  assert.equal(tracker.status.latencyMs, null);
});

test('switchCamera：關舊串流、用新 deviceId 開、不重新載入模型', async () => {
  const { tracker, media, model } = setup();
  await tracker.start();
  await tracker.switchCamera('cam2');
  assert.equal(model.created, 1);
  assert.equal(media.tracks[0].stopped, true);
  assert.deepEqual(media.calls[1].video.deviceId, { exact: 'cam2' });
  assert.equal(tracker.status.state, 'ready');
});

test('listCameras：只列 videoinput', async () => {
  const media = fakeMedia({
    devices: [
      { kind: 'audioinput', deviceId: 'mic', label: '麥克風' },
      { kind: 'videoinput', deviceId: 'cam1', label: '內建' },
      { kind: 'videoinput', deviceId: 'cam2', label: '外接' },
    ],
  });
  assert.deepEqual(await HandTracker.listCameras(media), [
    { deviceId: 'cam1', label: '內建' },
    { deviceId: 'cam2', label: '外接' },
  ]);
});

// ---------- 最終審查後補的測試 ----------

test('記住的攝影機存在但打不開（被其他程式佔用）→ 改用預設攝影機，不會一直卡在鍵盤', async () => {
  const media = fakeMedia({ fail: c => (c.video.deviceId ? deviceError('NotReadableError') : null) });
  const { tracker, errors } = setup({ media });
  await tracker.start('busy');
  assert.equal(tracker.status.state, 'ready');
  assert.deepEqual(errors, []);
  assert.equal(media.calls[1].video.deviceId, undefined);
});

test('指定攝影機時權限被拒，不重試預設攝影機（權限是整個網站的，換一支也一樣）', async () => {
  const media = fakeMedia({ fail: () => deviceError('NotAllowedError') });
  const { tracker, errors } = setup({ media });
  await tracker.start('cam1');
  assert.equal(media.calls.length, 1);
  assert.deepEqual(errors, ['攝影機權限被拒絕']);
});

test('偵測連續出錯超過 gestureDetectErrorTimeout 秒 → 算失敗（退回鍵盤），只通知一次', async () => {
  const model = fakeModel(() => { throw new Error('WebGL 掛了'); });
  const { tracker, video, errors, clock } = setup({ model });
  await tracker.start();
  const original = console.error;
  console.error = () => {};
  try {
    for (let i = 0; i < 30 && video.callbacks.size; i++) {
      clock.t += 100;
      video.tick();
    }
  } finally {
    console.error = original;
  }
  assert.deepEqual(errors, ['手部偵測一直出錯']);
  assert.equal(tracker.status.state, 'error');
  assert.equal(video.callbacks.size, 0);
});

test('偵測偶爾出錯一次、之後恢復 → 錯誤訊息清掉，不算失敗', async () => {
  let broken = true;
  const model = fakeModel(() => { if (broken) throw new Error('一下下'); return { landmarks: [] }; });
  const { tracker, video, errors } = setup({ model });
  await tracker.start();
  const original = console.error;
  console.error = () => {};
  try {
    video.tick();
    assert.ok(tracker.status.error);
    broken = false;
    video.tick();
  } finally {
    console.error = original;
  }
  assert.equal(tracker.status.error, null);
  assert.deepEqual(errors, []);
});
