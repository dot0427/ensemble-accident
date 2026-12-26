# 麥克風吹氣實作計畫

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 兩位玩家各自對著自己的 USB 麥克風吹氣（低頻風聲超過各自的門檻才算），工作人員開場用設定畫面分配 1P／2P 並量底噪，設定存在瀏覽器裡；麥克風失敗時自動退回鍵盤。

**Architecture:** 吹氣的計算（音量、底噪、門檻、換算、判斷哪一支在吹、存檔格式）全部放在不碰瀏覽器 API 的 `breath.js`；`mic.js` 負責開麥克風和每位玩家的 `MicInput`，`micSetup.js` 是設定流程的狀態機，兩者的瀏覽器 API（`mediaDevices`、建立分析節點）都從參數注入，所以能在 Node 用假物件測。設定畫面的 DOM（`micSetupScreen.js`）和 `main.js` 的接線只在瀏覽器驗證。判定和遊戲流程不改，只有 `game.js` 的 AudioContext 改成從共用的 `src/audio/context.js` 拿。

**Tech Stack:** 純 HTML／JavaScript（ES modules）、Web Audio（`MediaStreamSource`、`BiquadFilter`、`AnalyserNode`）、`getUserMedia`、`localStorage`、Node.js 內建 `node:test`。

**Spec:** `docs/superpowers/specs/2026-12-23-mic-breath-design.md`

## Global Constraints

- 純 HTML、JavaScript（ES modules），不用框架、不加打包工具、不新增套件、不加 `package.json`
- 判定（`judge.js`）、玩家（`player.js`）不改；`game.js` 只改 AudioContext 的來源
- 輸入來源是任何有 `read()` 回傳 `{ breath: 0–100, pitch: 0–1, active: boolean }` 的物件；遊戲邏輯不可以依賴麥克風或 Web Audio 分析節點
- 開麥克風一律 `deviceId: { exact: … }`，`echoCancellation: false`、`noiseSuppression: false`、`autoGainControl: false`
- 只看低頻：`MediaStreamSource → BiquadFilter(lowpass, CONFIG.micLowpassHz, Q 0.7) → AnalyserNode(fftSize 1024)`；麥克風**不接** `destination`
- 1P／2P 用「請對著 1P 的麥克風吹氣」分配，不可以用裝置名稱
- 濾掉 `deviceId` 為 `default`、`communications`；比對 `track.getSettings().deviceId` 去掉重複
- 註解和畫面文字用繁體中文；程式要讓沒用過 React 的人看得懂
- 只支援 Chrome／Edge
- 所有可調數值放 `src/game/config.js` 的 `CONFIG`
- 測試指令：專案根目錄 `node --test tests/`（一定要加 `tests/`）

## Review Focus

1. 設定畫面「開啟中」（權限視窗還沒按、或 `getUserMedia` 還在等）就按「取消」或「重來」：之後才打開的串流要被關掉，麥克風燈不會一直亮。預期：任何時候設定流程最多一組串流（Task 3 測試「begin 等待中 close，之後開好的串流全部被關掉」「begin 兩次只留第二次的串流」）
2. 遊戲中拔掉一支麥克風：預期兩位玩家的吹氣都改鍵盤、跳出提示、這一局繼續（Task 2 測試 `ended` → `onError` 只呼叫一次、另一支也被關掉；Task 4 瀏覽器驗證）
3. `localStorage` 裡的設定壞掉、被封鎖或讀寫丟例外：預期當成沒有設定、預設鍵盤，頁面照常（Task 1 測試）
4. 某支麥克風完全靜音（讀到 -100 dB）：門檻不可以低到任何雜訊都算吹氣（Task 1 測試 `thresholdFromFloor(-100) → -60`）
5. 重新整理後還沒點任何東西（AudioContext 還沒開始跑）：`breath` 必須是 0，不可以是舊資料造成音符亮（Task 2 的瀏覽器 `createChannel` 在 `state !== 'running'` 時回傳 -100；Task 2 測試 MicInput 在 channel 回傳 -100 時 breath 為 0）

---

## 檔案結構

```
src/input/breath.js         ← Task 1：吹氣的純計算、BlowDetector、存檔格式
src/game/config.js          ← Task 1：mic… 數值
src/audio/context.js        ← Task 2：共用 AudioContext
src/game/game.js            ← Task 2：改用共用 AudioContext
src/input/mic.js            ← Task 2：開麥克風、分析節點、MicInput、MicManager
src/input/micSetup.js       ← Task 3：設定流程的狀態機 MicSetupFlow（可以在 Node 測）
src/input/combine.js        ← Task 4：pickInput（四種吹氣／音高組合）
src/ui/micSetupScreen.js    ← Task 4：設定畫面的 DOM 與音量條（只能瀏覽器驗證）
src/main.js、index.html     ← Task 4：吹氣選擇、設定按鈕、狀態、說明文字、失敗退回鍵盤
CLAUDE.md                   ← Task 4：進度與執行方式
tests/breath.test.js、tests/mic.test.js、tests/micSetup.test.js、tests/combine.test.js
```

和設計文件的差別：設計把設定畫面寫成一個檔案 `src/ui/micSetup.js`。這裡拆成「流程」（`src/input/micSetup.js`，可以測）和「畫面」（`src/ui/micSetupScreen.js`），理由跟手勢把 `gesture.js` 和 `preview.js` 分開一樣：流程裡的取消、重來、分配規則是最容易出錯的地方，要能自動測試。

另一個差別：設計寫「按完成後關掉候選以外的麥克風」（沿用設定時開的串流）。這裡改成**設定畫面關掉自己開的全部麥克風，再由 `MicManager.start(setup)` 重新開那兩支**：跟「重新整理後用存檔開」走同一條路，少一種狀態要處理，代價是按完成後多等一下開麥克風的時間（通常不到 1 秒，沒驗證過）。

---

### Task 1: 吹氣的純計算（音量、底噪、門檻、換算、分配、存檔）

**Files:**
- Create: `src/input/breath.js`
- Modify: `src/game/config.js`
- Test: `tests/breath.test.js`

**Interfaces:**
- Consumes: 無
- Produces（全部從 `src/input/breath.js` export）：
  - `rmsDb(samples: ArrayLike<number>) → number`：`20·log10(rms)`；rms 為 0 回傳 -100
  - `percentile(values: number[], p: number) → number`：nearest-rank（排序後取第 `ceil(p·n) − 1` 個，最小 0）；不改動傳入的陣列
  - `floorFromLevels(levels: number[]) → number`：`percentile(levels, 0.9)`
  - `thresholdFromFloor(floorDb, config) → number`：`max(floorDb + config.micThresholdMargin, config.micMinThreshold)`
  - `breathFromDb(db, thresholdDb, config) → number`：`50 + (db − thresholdDb) × config.micBreathScale`，限制在 0–100
  - `isWeakBlow(peakDb, thresholdDb, config) → boolean`：`peakDb − thresholdDb < config.micWeakBlowMargin`
  - `filterRealMics(devices) → [{ deviceId, label }]`：只留 `kind === 'audioinput'`，去掉 `default`、`communications`；去掉後是空的就回傳全部 `audioinput`
  - `class BlowDetector({ candidates: [{ deviceId, floorDb, thresholdDb }], config })`，`update(levels: { [deviceId]: db }, tSec) → { deviceId, peakDb } | null`
  - `MIC_SETUP_KEY = 'ensemble.mics'`、`parseMicSetup(text: string | null) → setup | null`、`loadMicSetup(storage) → setup | null`、`saveMicSetup(storage, setup) → boolean`
  - setup 的形狀：`{ version: 1, players: [{ deviceId, label, floorDb, thresholdDb }, { … }] }`
  - `CONFIG` 新增：`micLowpassHz: 250`、`micCalibrateSeconds: 2`、`micThresholdMargin: 15`、`micMinThreshold: -60`、`micBreathScale: 2.5`、`micAssignHoldSeconds: 0.3`、`micWeakBlowMargin: 6`（每個加一行繁中註解，`micThresholdMargin` 註明「沒驗證過，要實測」）

`BlowDetector` 的規則（設計文件「分配 1P／2P」的具體做法）：每次 `update` 時，在「這一刻 `db > thresholdDb`」的候選裡找上升量（`db − floorDb`）最大的，叫它「領先者」。領先者跟上一次相同就繼續計時並更新最大值 `peakDb`；換人或沒有人超過門檻就重新起算。領先者從開始領先算起 `t − since ≥ config.micAssignHoldSeconds` 時回傳 `{ deviceId, peakDb }`，否則回傳 `null`。`levels` 裡沒有的候選當成 -100。

`parseMicSetup` 回傳 null 的情況：`text` 是 null、JSON 壞掉、`version !== 1`、`players` 不是長度 2 的陣列、任一位的 `deviceId` 不是非空字串、`thresholdDb` 不是有限數字。`loadMicSetup`／`saveMicSetup` 包 try/catch：`storage` 讀寫丟例外時分別回傳 null／false。

- [ ] **Step 1: 寫失敗的測試** `tests/breath.test.js`

```js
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
function feed(detector, frames) { // frames: [{ t, A, B }]，回傳最後一個非 null 的結果
  let result = null;
  for (const { t, ...levels } of frames) result = detector.update(levels, t) ?? result;
  return result;
}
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
  assert.equal(feed(d, frames), null);           // 0.3～0.5 只有 0.2 秒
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
  const bad = (patch) => JSON.stringify({ ...goodSetup, players: [{ ...goodSetup.players[0], ...patch }, goodSetup.players[1]] });
  assert.equal(parseMicSetup(bad({ deviceId: '' })), null);
  assert.equal(parseMicSetup(bad({ thresholdDb: 'x' })), null);
});

test('localStorage 丟例外時：讀回傳 null、寫回傳 false，不會讓程式壞掉', () => {
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(loadMicSetup(broken), null);
  assert.equal(saveMicSetup(broken, goodSetup), false);
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `node --test tests/`
Expected: `tests/breath.test.js` FAIL（找不到 `src/input/breath.js`），其他測試照樣通過

- [ ] **Step 3: 實作 `src/input/breath.js` 和 `config.js` 的 mic… 數值**（照 Interfaces；檔案開頭註解說明「這裡不碰瀏覽器 API，所以可以在 Node 測」，`config.js` 加一個 `// ---------- 麥克風吹氣：設計見 docs/superpowers/specs/2026-12-23-mic-breath-design.md ----------` 區塊）

- [ ] **Step 4: 跑測試確認通過**

Run: `node --test tests/`
Expected: 全部 PASS

- [ ] **Step 5: Commit**

```bash
git add src/input/breath.js src/game/config.js tests/breath.test.js
git commit -m "麥克風：吹氣的純計算（音量、底噪、門檻、分配、存檔）"
```

---

### Task 2: 共用 AudioContext、開麥克風、MicInput、MicManager

**Files:**
- Create: `src/audio/context.js`、`src/input/mic.js`
- Modify: `src/game/game.js`（`start()` 的 `new AudioContext()` 改成 `getAudioContext()`，檔頭註解補一句「共用的 AudioContext 見 src/audio/context.js」）
- Test: `tests/mic.test.js`

**Interfaces:**
- Consumes: Task 1 的 `breathFromDb`、`filterRealMics`、`CONFIG.micLowpassHz`
- Produces：
  - `src/audio/context.js`：`getAudioContext() → AudioContext`（第一次呼叫才 `new AudioContext()`，之後回傳同一個）
  - `src/input/mic.js` export：
    - `micConstraints(deviceId) → { audio: { deviceId: { exact: deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false }`
    - `micErrorMessage(error) → string`：`NotAllowedError`／`SecurityError` → `麥克風權限被拒絕`；`NotFoundError`／`OverconstrainedError` → `找不到設定的麥克風，請按「設定麥克風」重新設定`；`NotReadableError`／`AbortError` → `麥克風被其他程式佔用`；其他 → `error.message || String(error)`
    - `SAME_DEVICE_MESSAGE = '系統把兩支麥克風當成同一支'`
    - channel 介面：`{ readDb(): number, close(): void }`。瀏覽器預設的 `createChannel(stream)` 在 `getAudioContext()` 上接 `MediaStreamSource → BiquadFilter(lowpass, micLowpassHz, Q 0.7) → AnalyserNode(fftSize 1024)`，`readDb()` 用 `rmsDb`；**AudioContext 的 `state !== 'running'` 時直接回傳 -100**（設計文件「沒驗證過 suspended 時會不會是舊資料」，這樣就不用賭）；`close()` 斷開節點
    - `async listMics(mediaDevices) → [{ deviceId, label }]`：先 `getUserMedia({ audio: true })` 取得權限並馬上關掉，再 `enumerateDevices()` → `filterRealMics`
    - `async openMics({ mediaDevices, createChannel }, devices) → [{ deviceId, label, actualId, stream, channel }]`：依序用 `micConstraints` 開每一支；`actualId` ＝ `track.getSettings().deviceId ?? deviceId`；`actualId` 重複的只留第一個，其餘的串流馬上關掉。任一支開失敗時，把已開的全部關掉再丟出原本的錯誤
    - `closeMic(mic)`：`channel.close()`、停掉串流的所有 track
    - `class MicInput({ config })`：`attach(channel, thresholdDb)`、`detach()`、`read() → { breath, pitch: 0.5, active: true }`；沒有 channel 時 breath 0
    - `class MicManager({ inputs: [MicInput, MicInput], config, onError, onChange, deps })`，`deps = { mediaDevices, createChannel }`（瀏覽器預設 `navigator.mediaDevices` 和上面的 `createChannel`）
      - `status = { state: 'idle' | 'loading' | 'ready' | 'error', error: string | null, labels: [string, string] | null }`；state 改變時呼叫 `onChange()`
      - `async start(setup)`：先 `stop` 掉舊的；`openMics` 開 `setup.players` 的兩支；開出來少於兩支（重複）→ `fail(SAME_DEVICE_MESSAGE)`；每支 track 的 `ended` → `fail('麥克風中斷')`；成功時 `inputs[i].attach(mics[i].channel, setup.players[i].thresholdDb)`、`labels` 用 setup 的 label、state ready
      - `stop()`：關掉所有麥克風、`inputs` 全部 `detach()`、state idle
      - 失敗（`fail(message)`）：關掉所有麥克風、`detach()`、state error、`onError(message)` 呼叫一次
      - 用跟 `HandTracker` 一樣的「啟動編號」（`runId`）：每次 start／stop 加一，`await` 回來後編號不是自己的，就關掉剛開的麥克風並結束

- [ ] **Step 1: 寫失敗的測試** `tests/mic.test.js`

假物件：`fakeTrack(actualId)`（記錄 `stopped`、`addEventListener`、可以手動觸發 `ended`、`getSettings() → { deviceId: actualId }`）；`fakeMedia({ fail, actualIds, gate })`：`getUserMedia(constraints)` 記下參數、有 `gate` 就先等它、`fail(constraints)` 回傳錯誤就丟出、否則回傳 `{ getTracks, getAudioTracks }`，`actualIds` 可以把 `exact` 的 id 對應到別的實際 id（模擬兩支是同一支）；`fakeChannel(db)`：`readDb()` 回傳可改的 `channel.db`、記錄 `closed`；`createChannel = stream => fakeChannel(-80)` 並把建立的 channel 存起來給測試改音量。

```js
const setup = { version: 1, players: [
  { deviceId: 'a', label: 'Mic A', floorDb: -72, thresholdDb: -57 },
  { deviceId: 'b', label: 'Mic B', floorDb: -70, thresholdDb: -55 },
] };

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
  input.attach(fakeChannel(-100), -57);
  assert.equal(input.read().breath, 0);
});

test('MicManager：用存檔開兩支 → ready、labels、read() 依音量回傳 breath', async () => {
  // 用 createChannel 存下來的 channel 把 1P 的音量改成 -37（比門檻 -57 高 20 dB）
  // 預期：status.state 'ready'、labels ['Mic A', 'Mic B']、inputs[0].read().breath 100、inputs[1].read().breath 0
  // getUserMedia 的參數依序是 micConstraints('a')、micConstraints('b')
});

test('MicManager：其中一支 NotFoundError → error、onError 呼叫一次（訊息是 micErrorMessage 的對應文字）、已開的那支被關掉', async () => {});

test('MicManager：兩支的實際 deviceId 相同 → error、訊息是 SAME_DEVICE_MESSAGE、兩支串流都被關掉', async () => {});

test('MicManager：track 觸發 ended → error「麥克風中斷」、onError 只呼叫一次（另一支再 ended 也不會再叫）、兩支都被關掉、read().breath 變 0', async () => {});

test('MicManager：開啟中呼叫 stop，之後才開好的串流被關掉、state 是 idle、onError 沒被呼叫', async () => {
  // gate 先擋住 getUserMedia → start(setup) → stop() → 放開 gate → 等 start 結束
});

test('MicManager：start 兩次（第一次還在開）→ 只有第二次的兩支串流沒被關掉', async () => {});

test('openMics：第二支丟錯時，第一支的串流被關掉，丟出原本的錯誤', async () => {});

test('listMics：先取得權限並關掉那個串流，再回傳 filterRealMics 的結果', async () => {});

test('micErrorMessage：NotAllowedError、OverconstrainedError、NotReadableError、其他', () => {
  assert.equal(micErrorMessage({ name: 'NotAllowedError' }), '麥克風權限被拒絕');
  assert.equal(micErrorMessage({ name: 'OverconstrainedError' }), '找不到設定的麥克風，請按「設定麥克風」重新設定');
  assert.equal(micErrorMessage({ name: 'NotReadableError' }), '麥克風被其他程式佔用');
  assert.equal(micErrorMessage({ name: 'X', message: '怪事' }), '怪事');
});
```

（空的測試本體：實作者依註解和 Interfaces 寫出斷言；每個測試至少斷言 `status.state`、`onError` 呼叫次數、每個 fake track 的 `stopped`。）

- [ ] **Step 2: 跑測試確認失敗**

Run: `node --test tests/`
Expected: `tests/mic.test.js` FAIL（找不到 `src/audio/context.js`／`src/input/mic.js`）

- [ ] **Step 3: 實作 `src/audio/context.js`、`src/input/mic.js`，改 `game.js`**（`mic.js` 的 `browserDeps()` 只在沒傳 `deps` 時才執行，跟 `handTracker.js` 一樣，Node 測試不會碰到 `navigator`）

- [ ] **Step 4: 跑測試確認通過**

Run: `node --test tests/`
Expected: 全部 PASS（包含既有的 `player`、`judge` 等測試）

- [ ] **Step 5: Commit**

```bash
git add src/audio/context.js src/input/mic.js src/game/game.js tests/mic.test.js
git commit -m "麥克風：共用 AudioContext、開麥克風、MicInput 與 MicManager"
```

---

### Task 3: 設定流程（MicSetupFlow）

**Files:**
- Create: `src/input/micSetup.js`
- Test: `tests/micSetup.test.js`

**Interfaces:**
- Consumes: Task 1 的 `floorFromLevels`、`thresholdFromFloor`、`BlowDetector`、`isWeakBlow`；Task 2 的 `listMics`、`openMics`、`closeMic`、`micErrorMessage`、`SAME_DEVICE_MESSAGE`
- Produces：`class MicSetupFlow({ config, deps })`，`deps = { mediaDevices, createChannel }`（瀏覽器預設同 `mic.js`）
  - `step`：`'idle' | 'opening' | 'calibrate' | 'assign1' | 'assign2' | 'test' | 'error'`
  - `error: string | null`
  - `async begin()`：先 `close()` 舊的；step `opening`；`listMics` → 少於兩支 → step `error`、`error = '只找到 N 支麥克風，請再插一支後按重來'`；`openMics` → 去重後少於兩支 → `error = SAME_DEVICE_MESSAGE + '，請換一個 USB 插孔或換一支麥克風'`；丟錯 → `error = micErrorMessage(e)`；成功 → step `calibrate`。用啟動編號：`await` 回來後編號不是自己的，就關掉剛開的麥克風並結束
  - `update(tSec)`：每支麥克風讀一次 `channel.readDb()`，存成這一刻的 `db`（`levels()` 用同一個值，不重讀）
    - `calibrate`：第一次 update 記下開始時間，收集每支的 db；滿 `micCalibrateSeconds` → 每支算 `floorDb`、`thresholdDb`，step `assign1`，建立含全部麥克風的 `BlowDetector`
    - `assign1`／`assign2`：`detector.update` 有結果 → `assigned[i] = { deviceId, peakDb, weak: isWeakBlow(...) }`；`assign1` 之後建立排除 1P 那支的 detector，step `assign2`；`assign2` 之後 step `test`
    - 其他 step：只更新 db
  - `levels() → [{ deviceId, label, db, thresholdDb: number | null, player: 0 | 1 | null }]`：全部麥克風；`test` 這一步只回傳分配好的兩支，依 1P、2P 排序
  - `assigned: [{ deviceId, peakDb, weak } | null, … | null]`
  - `result() → setup`：只在 step `test` 時有效，形狀同 Task 1 的 setup（`label` 取裝置名稱）
  - `close()`：關掉所有麥克風、啟動編號加一、step `idle`

- [ ] **Step 1: 寫失敗的測試** `tests/micSetup.test.js`（假物件同 Task 2：可以從 `tests/mic.test.js` 複製 `fakeTrack`／`fakeMedia`／`fakeChannel`；`enumerateDevices` 回傳指定的 audioinput 清單；測試直接改 channel 的 `db` 模擬吹氣）

```js
// 三支麥克風 a、b、c；底噪都在 -80 附近 → 門檻 -65
test('完整流程：量底噪 2 秒 → 吹 b 成為 1P → 吹 a 成為 2P → test，result() 的 players 依序是 b、a', async () => {
  // begin() 後 step 'calibrate'；t = 0～2.0 每 0.05 秒 update，db 都是 -80 → step 'assign1'
  // b 的 db 改 -40，a、c 留 -80，0.35 秒後 → step 'assign2'、assigned[0].deviceId 'b'、weak false
  // a 改 -40（b 回到 -80），0.35 秒後 → step 'test'
  // result()：version 1、players[0].deviceId 'b'、players[0].thresholdDb -65、players[1].deviceId 'a'
  // levels() 在 test 這一步只有 b（player 0）和 a（player 1）
});

test('第 ③ 步吹 1P 那支（b）不會被分配成 2P', async () => {});

test('試吹太小聲：比門檻只高 3 dB → assigned[0].weak 是 true，照樣進下一步', async () => {});

test('只有一支麥克風 → step error，error 是「只找到 1 支麥克風，請再插一支後按重來」', async () => {});

test('兩支的實際 deviceId 相同 → step error，訊息含 SAME_DEVICE_MESSAGE，串流都被關掉', async () => {});

test('權限被拒 → step error，error 是「麥克風權限被拒絕」', async () => {});

test('begin 等待中 close，之後開好的串流全部被關掉、step 是 idle', async () => {});

test('begin 兩次（第一次還在開）→ 只有第二次的串流沒被關掉', async () => {});

test('close() 關掉所有已開的麥克風', async () => {});
```

（空的測試本體：實作者依註解寫出斷言。）

- [ ] **Step 2: 跑測試確認失敗**

Run: `node --test tests/`
Expected: `tests/micSetup.test.js` FAIL（找不到 `src/input/micSetup.js`）

- [ ] **Step 3: 實作 `src/input/micSetup.js`**

- [ ] **Step 4: 跑測試確認通過**

Run: `node --test tests/`
Expected: 全部 PASS

- [ ] **Step 5: Commit**

```bash
git add src/input/micSetup.js tests/micSetup.test.js
git commit -m "麥克風：設定流程（量底噪、分配 1P／2P、試吹）"
```

---

### Task 4: 接進遊戲（輸入組合、設定畫面、開始畫面、失敗退回鍵盤）

**Files:**
- Modify: `src/input/combine.js`、`src/main.js`、`index.html`、`CLAUDE.md`
- Create: `src/ui/micSetupScreen.js`
- Test: `tests/combine.test.js`（新增 `pickInput` 的測試）；其餘瀏覽器驗證

**Interfaces:**
- Consumes: Task 1 的 `loadMicSetup`、`saveMicSetup`；Task 2 的 `MicInput`、`MicManager`、`getAudioContext`；Task 3 的 `MicSetupFlow`
- Produces：
  - `src/input/combine.js` export `pickInput({ breathMode: 'mic' | 'keyboard', pitchMode: 'gesture' | 'keyboard', keyboard, gesture, mic }) → input`：照設計文件「輸入組合」的表；鍵盤＋鍵盤回傳 `keyboard` 本身，其他回傳 `new CombinedInput(...)`
  - `src/ui/micSetupScreen.js` export `class MicSetupScreen({ root, onDone(setup), onCancel() })`：`open()` 建立新的 `MicSetupFlow`、呼叫 `getAudioContext().resume()` 和 `flow.begin()`、啟動自己的 requestAnimationFrame 迴圈（每幀 `flow.update(getAudioContext().currentTime)`、更新提示文字和音量條）；`close()` 停迴圈、`flow.close()`

**設定畫面（`index.html` 的 `#micSetupScreen`，`.overlay`，預設 hidden）**的內容與文字照設計文件「麥克風設定畫面」：

- 提示文字依 step：`opening` 「正在開啟麥克風…（瀏覽器詢問時請按允許）」、`calibrate` 「① 請保持安靜 2 秒……」、`assign1` 「② 請對著 1P 的麥克風吹氣」、`assign2` 「③ 請對著 2P 的麥克風吹氣」、`test` 「④ 試吹看看。超過門檻線時條會變成玩家顏色；試吹不容易超過門檻，可能是量底噪時有聲音，請按重來」、`error` 顯示 `flow.error`
- 音量條：每支麥克風一列「名稱、條（寬度用 -70～0 dB 對應 0～100%，跟 `mic_test.html` 一樣）、門檻標記、`N dB（門檻 M）`」；`test` 這一步列名前加「1P」「2P」，超過門檻時條用玩家顏色（`--p1`、`--p2`）；`assigned[i].weak` 時那一列顯示「這支收音太小聲，可以靠近一點再吹」
- 按鈕「重來」（`flow.begin()`）、「取消」（`onCancel`）、「完成」（只有 step `test` 能按，`onDone(flow.result())`）；按鈕和重來也呼叫 `getAudioContext().resume()`

**`main.js`**：

- 每位玩家多一個 `MicInput`；一個 `MicManager({ inputs: mics, onError: onMicError, onChange: showMicStatus })`；`window.__mics = micManager`（跟 `__tracker` 一樣給 Console 除錯）
- `breathMode`、`pitchMode` 兩個變數；`applyInputs()` 用 `pickInput` 設定兩位玩家的輸入；原本 `setMode` 改名 `setPitchMode`，裡面換輸入的那行改呼叫 `applyInputs()`
- `setBreathMode(mode)`：更新 radio、說明文字（`.help-breath-mic`／`.help-breath-keyboard`）、底部提示；`mic` 時 `const setup = loadMicSetup(localStorage)`，有就 `micManager.start(setup)`，沒有就 `breathMode` 先維持鍵盤並打開設定畫面；`keyboard` 時 `micManager.stop()`、清空麥克風狀態文字
- 設定畫面 `onDone(setup)`：`saveMicSetup(localStorage, setup)`（回傳 false 時狀態文字附註「瀏覽器不允許儲存，重新整理後要再設定一次」）、`hide()` 設定畫面、`setBreathMode('mic')` 但直接用這個 setup 開（不重讀 localStorage）；`onCancel()`：`hide()` 設定畫面，吹氣模式不變（原本是麥克風就維持、原本是鍵盤就維持）
- `onMicError(message)`：`setBreathMode('keyboard')`、狀態文字「麥克風失敗，已改用鍵盤：原因」，開始畫面已經隱藏時 `showToast` 同樣的文字
- `showMicStatus()`：`loading` 「麥克風：開啟中…」、`ready` 「麥克風：準備好了（1P：名稱、2P：名稱）」、`error` 不在這裡寫（交給 `onMicError`）
- 頁面載入：`setPitchMode('gesture')` 照舊；`loadMicSetup(localStorage)` 有就 `setBreathMode('mic')`，沒有就 `setBreathMode('keyboard')`（**不**自動打開設定畫面）
- `localStorage` 本身取不到（例如被封鎖時存取 `window.localStorage` 就丟例外）：包一層 `safeStorage()`，取不到時用一個不會存東西的假 storage

**`index.html`**：開始畫面的 `.mode` 下面加一行「吹氣：◉ 麥克風 ○ 鍵盤 [設定麥克風]」（`name=breathMode`，按鈕 `#btnMicSetup` 兩種模式都顯示）；狀態文字多一行 `#micStatus`；兩張說明卡的「空白鍵／Enter 按住吹氣」加上 `help-breath-keyboard`，另加 `help-breath-mic` 的「對著麥克風吹氣」；底部 `.hint` 依模式換文字；設定畫面的 CSS 沿用 `.overlay`、`.panel`、`.card`，音量條沿用 `mic_test.html` 的 `.bar`／`.mark` 樣式。

- [ ] **Step 1: 寫失敗的測試**（加到 `tests/combine.test.js`）

```js
test('pickInput：鍵盤＋鍵盤直接回傳鍵盤本身（不包 CombinedInput，避免讀兩次）', () => {
  const keyboard = { read: () => ({ breath: 100, pitch: 0.2, active: true }) };
  assert.equal(pickInput({ breathMode: 'keyboard', pitchMode: 'keyboard', keyboard, gesture: {}, mic: {} }), keyboard);
});

test('pickInput：麥克風＋鍵盤 → breath 來自麥克風，pitch、active 來自鍵盤', () => {
  const keyboard = { read: () => ({ breath: 100, pitch: 0.2, active: true }) };
  const mic = { read: () => ({ breath: 30, pitch: 0.5, active: true }) };
  assert.deepEqual(pickInput({ breathMode: 'mic', pitchMode: 'keyboard', keyboard, gesture: {}, mic }).read(),
    { breath: 30, pitch: 0.2, active: true });
});

test('pickInput：麥克風＋手勢 → breath 來自麥克風，pitch、active 來自手勢；鍵盤＋手勢 → breath 來自鍵盤', () => {
  const keyboard = { read: () => ({ breath: 100, pitch: 0.2, active: true }) };
  const gesture = { read: () => ({ breath: 0, pitch: 0.9, active: false }) };
  const mic = { read: () => ({ breath: 30, pitch: 0.5, active: true }) };
  assert.deepEqual(pickInput({ breathMode: 'mic', pitchMode: 'gesture', keyboard, gesture, mic }).read(),
    { breath: 30, pitch: 0.9, active: false });
  assert.deepEqual(pickInput({ breathMode: 'keyboard', pitchMode: 'gesture', keyboard, gesture, mic }).read(),
    { breath: 100, pitch: 0.9, active: false });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `node --test tests/`
Expected: `tests/combine.test.js` 的新測試 FAIL（`pickInput` 不存在）

- [ ] **Step 3: 實作 `pickInput`**

- [ ] **Step 4: 跑測試確認通過**

Run: `node --test tests/`
Expected: 全部 PASS

- [ ] **Step 5: 實作 `micSetupScreen.js`、`main.js`、`index.html`**（照上面的說明）

- [ ] **Step 6: 瀏覽器驗證（無視窗 Chrome，`--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`，只有一支假麥克風）**

在專案根目錄 `python3 -m http.server <port>`，逐項確認：

1. 沒有存檔時開頁面：吹氣預設鍵盤、設定畫面沒有自動跳出；Console 沒有錯誤（AudioContext 還沒啟動的警告不算）
2. 選「麥克風」→ 設定畫面打開，顯示「只找到 1 支麥克風，請再插一支後按重來」，「完成」不能按；按「取消」→ 吹氣仍是鍵盤，按開始、空白鍵照樣能讓音符亮
3. 在 Console 寫入一個 deviceId 不存在的存檔（`localStorage.setItem('ensemble.mics', …)`）後重新整理：吹氣自動改鍵盤，狀態文字是「麥克風失敗，已改用鍵盤：找不到設定的麥克風，請按「設定麥克風」重新設定」
4. 用假麥克風真正的 deviceId 寫兩位玩家都是同一支的存檔，重新整理：「麥克風失敗，已改用鍵盤：系統把兩支麥克風當成同一支」
5. 拒絕麥克風權限（不加 `--use-fake-ui-for-media-stream`，用 CDP `Browser.setPermission({ name: 'microphone' }, 'denied')`）→ 設定畫面顯示「麥克風權限被拒絕」
6. 設定畫面打開後按「取消」、按「開始」：按 Enter／空白鍵不會按到設定畫面或開始畫面的按鈕（焦點已離開）
7. 手勢模式下打開設定畫面：攝影機預覽照常，設定畫面的錯誤訊息正常顯示

假麥克風只有一支，`MicManager` 進不了 ready，所以「遊戲中拔掉麥克風 → 提示並改鍵盤」「設定流程跑完」只能靠 Task 2、3 的自動測試和使用者實機驗證。不要為了配合無視窗測試改程式。

- [ ] **Step 7: 更新 `CLAUDE.md`**：「目前進度與執行方式」加上「麥克風吹氣」完成、設計文件路徑、開始畫面的「吹氣：麥克風／鍵盤」與「設定麥克風」、`mic…` 開頭的可調數值、「設定和網址綁在一起（localhost 和 GitHub Pages 要各設定一次）」；後續步驟改成「聲音 → 形狀層 → 角色（使用者 2026-12-23 定的順序）」；把「吹氣：兩支 USB 麥克風」一節裡「正式的 `breath` 換算方式還沒定」改成指向設計文件

- [ ] **Step 8: 跑全部測試**

Run: `node --test tests/`
Expected: 全部 PASS

- [ ] **Step 9: Commit**

```bash
git add src/input/combine.js src/ui/micSetupScreen.js src/main.js index.html CLAUDE.md tests/combine.test.js
git commit -m "麥克風接進遊戲：吹氣選擇、設定畫面、失敗退回鍵盤"
```

---

## 交給使用者的實機驗證（寫在最後的回報裡）

- Mac，兩支麥克風（或內建麥克風＋另一支）：設定流程跑完；對 1P 吹只有 1P 的條動；安靜時音符不亮、吹氣時亮；吹氣時音符會不會一閃一閃；拔掉一支 → 提示並改鍵盤；重新整理後直接沿用設定
- 門檻 `micThresholdMargin`（15 dB）和 `micBreathScale` 是否合適
- 現場 Windows：兩支同型號 USB 麥克風能不能同時開、實際 deviceId 是否不同；在現場要用的網址上做一次設定
