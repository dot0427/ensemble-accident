# 手勢控制音高（MediaPipe）實作計畫

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 兩位玩家站在 webcam 前用右手捏手指、上下移動控制音高（吹氣仍用鍵盤），手勢失敗時自動退回鍵盤。

**Architecture:** 手勢的計算（鏡像、捏手指、分區、高度換音高、平滑、找不到手）全部放在不碰瀏覽器 API 的 `gesture.js`，用 `node --test` 測；`handTracker.js` 負責攝影機、MediaPipe 和偵測迴圈，瀏覽器 API 都從建構參數注入，所以啟動、換鏡頭、斷線這些流程也能用假物件測；`CombinedInput` 把「鍵盤吹氣＋手勢音高」合成一個輸入來源交給既有的 `Player`，判定和遊戲流程完全不改。

**Tech Stack:** 純 HTML／JavaScript（ES modules）、Canvas 2D、`getUserMedia`、`requestVideoFrameCallback`、專案內的 `@mediapipe/tasks-vision` 1.3.0（`assets/mediapipe/`）、Node.js 內建 `node:test`。

**Spec:** `docs/superpowers/specs/2026-12-18-gesture-pitch-design.md`

## Global Constraints

- 純 HTML、JavaScript（ES modules）、Canvas，不用框架、不加打包工具、不新增套件、不加 `package.json`
- MediaPipe 只能從 `assets/mediapipe/` 載入，不可以用 CDN
- 判定（`judge.js`）、玩家（`player.js`）、遊戲流程（`game.js`）**不改**，也不可以依賴 MediaPipe 或攝影機
- 輸入來源是任何有 `read()` 回傳 `{ breath: 0–100, pitch: 0–1, active: boolean }` 的物件
- 分區決定玩家，**不可以用 MediaPipe 的 handedness（左右手標籤）**
- 註解和畫面文字用繁體中文；程式要讓沒用過 React 的人看得懂
- 只支援 Chrome／Edge
- 所有可調數值放 `src/game/config.js` 的 `CONFIG`
- 測試指令：專案根目錄 `node --test tests/`（一定要加 `tests/`）
- 伺服器從專案根目錄啟動（`assets/` 的相對路徑）

## Review Focus

1. 按了「開始」之後，焦點還留在「音高：手勢／鍵盤」選項或攝影機選單上：2P 按 ↑／↓／Enter 會改到選項或換攝影機。預期：遊戲中這些鍵只控制遊戲（Task 6 的 `hide()` 讓 `document.activeElement` 失焦，瀏覽器驗證）
2. 快速連續切換「手勢／鍵盤」或在載入中換攝影機：同時開著兩個串流、兩個偵測迴圈，攝影機燈關不掉。預期：任何時候最多一個串流、一個迴圈（Task 4 測試「start 兩次只留一個串流」「載入中 stop，載入完成後不留串流」）
3. 遊戲中攝影機被拔掉或串流結束：預期自動改鍵盤、這一局繼續（Task 4 測試 track `ended` → `onError` 只呼叫一次；Task 6 瀏覽器驗證）
4. 記住的攝影機在現場電腦不存在（`OverconstrainedError`）：預期改開預設攝影機，不是直接失敗（Task 4 測試）
5. MediaPipe 每一幀都丟錯：預期迴圈繼續、錯誤只記錄一次、狀態顯示錯誤訊息，不會整個停住（Task 4 測試）

---

## 檔案結構

```
src/input/gesture.js      ← Task 1、2：純計算＋每位玩家的手勢輸入 GestureInput
src/input/combine.js      ← Task 3：CombinedInput
src/input/handTracker.js  ← Task 4：攝影機、MediaPipe、偵測迴圈（瀏覽器 API 由參數注入）
src/ui/preview.js         ← Task 5：攝影機預覽
src/ui/render.js          ← Task 3：active 為 false 時顯示「找不到手」
src/game/config.js        ← Task 1：手勢數值
src/main.js、index.html   ← Task 6：模式選擇、攝影機選單、退回鍵盤、回開始畫面
tests/gesture.test.js、tests/combine.test.js、tests/handTracker.test.js、tests/render.test.js
```

---

### Task 1: 手勢的幾何計算（鏡像、捏手指、高度換音高、分區）

**Files:**
- Create: `src/input/gesture.js`
- Modify: `src/game/config.js`
- Test: `tests/gesture.test.js`

**Interfaces:**
- Consumes: 無
- Produces（全部從 `src/input/gesture.js` export）：
  - `mirrorX(x: number) → number`：`1 − x`
  - `handPoint(landmarks) → { x, y }`：landmark 4、8 的中點，x 已鏡像
  - `pinchRatio(landmarks, aspect) → number`：`aspect` ＝ 影像寬 ÷ 高；距離用 `(x·aspect, y)` 計算；拇指尖（4）到食指尖（8）÷ 手腕（0）到中指根部（9）
  - `updatePinch(wasPinching: boolean, ratio: number, config) → boolean`：遲滯判斷
  - `pitchFromY(y: number, config) → number`：限制在 0–1
  - `assignHands(hands, wasPinching: [boolean, boolean], config) → [hand|null, hand|null]`：`hands` 每個元素是 `{ x, y, ratio }`（x 已鏡像）；回傳每位玩家選中的那隻手（同一個物件）
  - `CONFIG` 新增：`gestureBoundary: 0.5`、`gestureRangeTop: 0.2`、`gestureRangeBottom: 0.8`、`gesturePinchOn: 0.3`、`gesturePinchOff: 0.45`、`gestureLostTimeout: 0.3`、`gestureNumHands: 4`、`gestureFilter: { minCutoff: 1.0, beta: 5, dCutoff: 1.0 }`（One Euro 起始值，Task 2 用）

- [ ] **Step 1: 寫失敗的測試** `tests/gesture.test.js`

測試裡用 `makeHand({ thumb, index, wrist, middleBase })` 造 21 個 landmark 的陣列（沒指定的點填 `{x:0.5,y:0.5,z:0}`）。

```js
test('mirrorX：原始 0.2 翻轉後是 0.8', () => assert.equal(mirrorX(0.2), 0.8));

test('handPoint：拇指尖和食指尖的中點，x 鏡像', () => {
  const lm = makeHand({ thumb: { x: 0.1, y: 0.4 }, index: { x: 0.3, y: 0.6 } });
  const p = handPoint(lm);
  assert.ok(near(p.x, 0.8)); assert.ok(near(p.y, 0.5));
});

test('pinchRatio：指尖距離 ÷ 手掌大小', () => {
  // 手掌（0→9）直向 0.2，指尖橫向差 0.05；aspect 1 → 0.25
  const lm = makeHand({ wrist: {x:0.5,y:0.7}, middleBase: {x:0.5,y:0.5}, thumb: {x:0.5,y:0.4}, index: {x:0.55,y:0.4} });
  assert.ok(near(pinchRatio(lm, 1), 0.25));
});

test('pinchRatio：同一隻手在 16:9 和 4:3 換成像素後比例一致', () => {
  // 同一個實際形狀：橫向的正規化距離要依 aspect 縮放
  const hand = aspect => makeHand({ wrist:{x:0.5,y:0.7}, middleBase:{x:0.5,y:0.5}, thumb:{x:0.5,y:0.4}, index:{x:0.5 + 0.05 / aspect, y:0.4} });
  assert.ok(near(pinchRatio(hand(16/9), 16/9), pinchRatio(hand(4/3), 4/3)));
});

test('updatePinch：遲滯（0.3 捏住、0.45 放開，中間維持）', () => {
  assert.equal(updatePinch(false, 0.2, CONFIG), true);
  assert.equal(updatePinch(false, 0.4, CONFIG), false);
  assert.equal(updatePinch(true, 0.4, CONFIG), true);
  assert.equal(updatePinch(true, 0.5, CONFIG), false);
});

test('pitchFromY：0.2 → 1、0.8 → 0、0.5 → 0.5、超出範圍限制在 0–1', () => {
  assert.ok(near(pitchFromY(0.2, CONFIG), 1));
  assert.ok(near(pitchFromY(0.8, CONFIG), 0));
  assert.ok(near(pitchFromY(0.5, CONFIG), 0.5));
  assert.equal(pitchFromY(0.05, CONFIG), 1);
  assert.equal(pitchFromY(0.95, CONFIG), 0);
});

test('assignHands：兩區各一隻手 → 各自歸屬（x 已鏡像）', () => {
  const a = { x: 0.3, y: 0.5, ratio: 0.8 }, b = { x: 0.8, y: 0.5, ratio: 0.8 };
  assert.deepEqual(assignHands([b, a], [false, false], CONFIG), [a, b]);
});

test('assignHands：同一區兩隻手 → 選捏住的', () => {
  const high = { x: 0.2, y: 0.3, ratio: 0.8 }, pinch = { x: 0.3, y: 0.6, ratio: 0.1 };
  assert.equal(assignHands([high, pinch], [false, false], CONFIG)[0], pinch);
});

test('assignHands：同一區兩隻手都沒捏 → 選位置高的（y 小）', () => {
  const low = { x: 0.2, y: 0.7, ratio: 0.8 }, high = { x: 0.3, y: 0.3, ratio: 0.8 };
  assert.equal(assignHands([low, high], [false, false], CONFIG)[0], high);
});

test('assignHands：上一刻在捏，比例 0.4 仍算捏住（用遲滯判斷）', () => {
  const holding = { x: 0.3, y: 0.7, ratio: 0.4 }, high = { x: 0.2, y: 0.3, ratio: 0.8 };
  assert.equal(assignHands([high, holding], [true, false], CONFIG)[0], holding);
});

test('assignHands：boundary 改 0.6，x=0.55 的手變成 1P', () => {
  const h = { x: 0.55, y: 0.5, ratio: 0.8 };
  assert.deepEqual(assignHands([h], [false, false], { ...CONFIG, gestureBoundary: 0.6 }), [h, null]);
  assert.deepEqual(assignHands([h], [false, false], CONFIG), [null, h]);
});

test('assignHands：沒有手 → [null, null]', () => {
  assert.deepEqual(assignHands([], [false, false], CONFIG), [null, null]);
});
```

- [ ] **Step 2: 執行，確認失敗**

Run: `node --test tests/`
Expected: `tests/gesture.test.js` 失敗，訊息是 `gesture.js` 不存在或沒有對應的 export；其他 38 個測試仍通過

- [ ] **Step 3: 實作 `src/input/gesture.js` 的六個函式，並在 `config.js` 加上 Interfaces 列出的數值**

`assignHands` 的選擇順序：依 `x < gestureBoundary` 分區 → 每區內 `updatePinch(wasPinching[區], ratio)` 為 true 的優先 → 再比 y 小的。config 每個新值都要有中文註解（意思和單位），沿用 `config.js` 現有格式。

- [ ] **Step 4: 執行，確認通過**

Run: `node --test tests/`
Expected: 全部通過（38 ＋ 新增的 gesture 測試）

- [ ] **Step 5: Commit**

```bash
git add src/input/gesture.js src/game/config.js tests/gesture.test.js
git commit -m "手勢：鏡像、捏手指判斷、高度換音高、分區選手"
```

---

### Task 2: 平滑（One Euro filter）與每位玩家的手勢輸入 `GestureInput`

**Files:**
- Modify: `src/input/gesture.js`
- Test: `tests/gesture.test.js`

**Interfaces:**
- Consumes: Task 1 的 `updatePinch`、`pitchFromY`、`CONFIG.gestureFilter`、`CONFIG.gestureLostTimeout`
- Produces：
  - `class OneEuroFilter({ minCutoff, beta, dCutoff })`：`filter(value, tSeconds) → number`、`reset()`
  - `class GestureInput({ config = CONFIG, now = () => performance.now() })`（`now` 回傳毫秒）
    - `update(hand: {x, y, ratio} | null, tMs: number)`：偵測迴圈每次偵測後呼叫
    - `read() → { breath: 0, pitch, active }`
    - `pinching: boolean`（唯讀狀態，給 `assignHands` 的 `wasPinching` 和預覽用）
    - `status: 'waiting' | 'pinch' | 'open' | 'lost'`（給預覽顯示）
    - `hand: {x, y, ratio} | null`：最近一次這位玩家選中的手（給預覽畫點）

One Euro 演算法（實作者可能沒寫過，照這個寫）：

```
alpha(cutoff, dt) = 1 / (1 + τ/dt)，τ = 1 / (2π·cutoff)
第一次：x̂ = x，dx̂ = 0
之後：dx = (x − x̂prev) / dt
      dx̂ = dx̂prev + alpha(dCutoff, dt)·(dx − dx̂prev)
      cutoff = minCutoff + beta·|dx̂|
      x̂ = x̂prev + alpha(cutoff, dt)·(x − x̂prev)
```

（起始值 `minCutoff 1.0, beta 5, dCutoff 1.0` 已在 30 次/秒的模擬中驗算：靜止雜訊的抖動降到約 11%，0.2→0.8 的階梯 1 幀內追到 0.06 以內。）

`GestureInput` 狀態規則（照 spec「每位玩家的手勢狀態」表）：

| 情況 | pitch | active | status |
|---|---|---|---|
| 從沒呼叫過 `update` | 0.5 | false | `waiting` |
| 有手、捏住（`updatePinch` 為 true） | 平滑後的 `pitchFromY(hand.y)`；從沒捏變成捏住的那一刻 `filter.reset()` | true | `pinch` |
| 有手、沒捏 | 停在最後的值 | true | `open` |
| `update(null)` 或沒有新偵測，距離最後一次看到手 ≤ `lostTimeout` | 維持 | 維持 | 維持 |
| 距離最後一次看到手 > `lostTimeout`（`read()` 用 `now()` 判斷，所以偵測迴圈停了也成立） | 維持 | false | `lost`；同時 `pinching = false`，手回來重捏時濾波器重新起算 |

- [ ] **Step 1: 寫失敗的測試**（加在 `tests/gesture.test.js`，用假時鐘 `let clock = 0; now: () => clock`）

```js
test('OneEuroFilter：靜止加雜訊，輸出抖動小於輸入的 40%', () => {
  const f = new OneEuroFilter(CONFIG.gestureFilter);
  const out = [];
  for (let i = 0; i < 60; i++) { const o = f.filter(0.5 + (i % 2 ? 0.01 : -0.01), i / 30); if (i >= 30) out.push(o); }
  assert.ok(stdDev(out) < 0.4 * 0.01);
});

test('OneEuroFilter：0.2 → 0.8 的階梯，0.2 秒內追到 0.06 以內', () => {
  const f = new OneEuroFilter(CONFIG.gestureFilter);
  let reached = Infinity;
  for (let i = 0; i < 90; i++) {
    const t = i / 30, o = f.filter(t < 1 ? 0.2 : 0.8, t);
    if (t >= 1 && Math.abs(o - 0.8) < 0.06) reached = Math.min(reached, t - 1);
  }
  assert.ok(reached <= 0.2);
});

test('OneEuroFilter：reset 後第一個值原樣輸出', () => {
  const f = new OneEuroFilter(CONFIG.gestureFilter);
  f.filter(0.2, 0); f.filter(0.2, 0.033); f.reset();
  assert.equal(f.filter(0.9, 0.066), 0.9);
});

test('GestureInput：還沒偵測 → pitch 0.5、active false、waiting', ...);
// assert.deepEqual(g.read(), { breath: 0, pitch: 0.5, active: false }); assert.equal(g.status, 'waiting')

test('GestureInput：捏住時跟著手（y=0.2 → pitch 1）', ...);
// g.update({x:0.3,y:0.2,ratio:0.1}, 0) → read().pitch 為 1、active true、status 'pinch'

test('GestureInput：放開後停住，仍 active', ...);
// 捏住在 y=0.5 → pitch 0.5；clock=100 update({x:0.3,y:0.2,ratio:0.8},100) → pitch 仍 0.5、active true、status 'open'

test('GestureInput：重新捏住時從當下的位置起算，不從舊值滑過去', ...);
// 捏住 y=0.8（pitch 0）→ 放開 → 在 y=0.2 重新捏住 → 第一個 read().pitch 就是 1

test('GestureInput：找不到手 0.29 秒仍 active，0.31 秒變 false 並顯示 lost', ...);
// update(hand,0)；clock=290; update(null,290) → active true；clock=310 → read().active false、status 'lost'、pinching false

test('GestureInput：偵測迴圈停了（之後沒有任何 update），read() 也會變 active false', ...);
// update(hand,0) 後不再 update；clock=400 → read().active false

test('GestureInput：pinching 給 assignHands 用', ...);
// 捏住後 g.pinching === true；放開後 false
```

（以 `...` 結尾的測試，註解那行就是它的步驟和斷言，實作者照寫成完整測試。）

- [ ] **Step 2: 執行，確認失敗**

Run: `node --test tests/`
Expected: 新增的測試失敗（`OneEuroFilter`／`GestureInput` 不存在），其他通過

- [ ] **Step 3: 在 `src/input/gesture.js` 實作 `OneEuroFilter`、`GestureInput`**（照上面的演算法和狀態表；註解解釋 One Euro 的直覺：「手慢時很平滑、手快時跟得上」）

- [ ] **Step 4: 執行，確認通過**

Run: `node --test tests/`
Expected: 全部通過

- [ ] **Step 5: Commit**

```bash
git add src/input/gesture.js tests/gesture.test.js
git commit -m "手勢：One Euro 平滑與每位玩家的手勢輸入狀態"
```

---

### Task 3: 合併輸入，以及畫面上的「找不到手」

**Files:**
- Create: `src/input/combine.js`
- Modify: `src/ui/render.js`（`drawPlayerDot` 附近）
- Test: `tests/combine.test.js`、`tests/render.test.js`

**Interfaces:**
- Consumes: 任何有 `read()` 的輸入來源
- Produces：
  - `class CombinedInput({ breathFrom, pitchFrom })`，`read() → { breath: breathFrom.read().breath, pitch: pitchFrom.read().pitch, active: pitchFrom.read().active }`（每個來源每次 `read()` 只呼叫一次）
  - `drawFrame` 在玩家 `player.last.active === false` 時，於圓點旁用玩家顏色寫「找不到手」

- [ ] **Step 1: 寫失敗的測試**

`tests/combine.test.js`：

```js
test('吹氣來自 breathFrom，音高和 active 來自 pitchFrom', () => {
  const c = new CombinedInput({
    breathFrom: { read: () => ({ breath: 100, pitch: 0.1, active: true }) },
    pitchFrom:  { read: () => ({ breath: 0, pitch: 0.7, active: false }) },
  });
  assert.deepEqual(c.read(), { breath: 100, pitch: 0.7, active: false });
});

test('每個來源每次只讀一次（鍵盤的 read 會推進連發計時）', () => {
  let a = 0, b = 0;
  const c = new CombinedInput({ breathFrom: { read: () => (a++, { breath: 0, pitch: 0, active: true }) },
                                pitchFrom:  { read: () => (b++, { breath: 0, pitch: 0, active: true }) } });
  c.read();
  assert.deepEqual([a, b], [1, 1]);
});
```

`tests/render.test.js` 新增（用 Proxy 做一個記錄 `fillText` 的假 ctx，其他方法都當成什麼都不做）：

```js
function fakeCtx() {
  const texts = [];
  const ctx = new Proxy({}, {
    get: (obj, key) => key === 'texts' ? texts
      : key === 'fillText' ? (t) => texts.push(t)
      : key in obj ? obj[key] : () => {},
    set: (obj, key, v) => { obj[key] = v; return true; },
  });
  return ctx;
}

test('active 為 false 的玩家，畫面出現「找不到手」；active 為 true 不出現', () => {
  const notes = buildTimedNotes(TWINKLE.parts[0], TWINKLE.bpm);
  const player = active => ({ last: { breath: 0, pitch: 0.5, active }, lit: [], hitRate: () => 0 });
  const ctx = fakeCtx();
  drawFrame(ctx, { width: 1000, height: 600 }, { notesByPlayer: [notes, notes], players: [player(false), player(true)], t: 0, config: CONFIG });
  assert.equal(ctx.texts.filter(t => t.includes('找不到手')).length, 1);
});
```

- [ ] **Step 2: 執行，確認失敗**

Run: `node --test tests/`
Expected: `combine.test.js` 因檔案不存在失敗；render 新測試失敗（找到 0 個「找不到手」）

- [ ] **Step 3: 實作 `CombinedInput`；在 `render.js` 加「找不到手」**

文字位置：1P 寫在圓點右側、2P 寫在圓點左側（都朝畫面中間），字級約 18px，玩家顏色。只在 `active === false` 時畫。

- [ ] **Step 4: 執行，確認通過**

Run: `node --test tests/`
Expected: 全部通過

- [ ] **Step 5: Commit**

```bash
git add src/input/combine.js src/ui/render.js tests/combine.test.js tests/render.test.js
git commit -m "合併輸入（鍵盤吹氣＋手勢音高）與找不到手的提示"
```

---

### Task 4: `HandTracker`：攝影機、MediaPipe、偵測迴圈

**Files:**
- Create: `src/input/handTracker.js`
- Test: `tests/handTracker.test.js`

**Interfaces:**
- Consumes: Task 1 的 `handPoint`、`pinchRatio`、`assignHands`；Task 2 的 `GestureInput`（`update`、`pinching`）
- Produces：

```
class HandTracker({
  inputs,                       // [GestureInput, GestureInput]
  config = CONFIG,
  onError = () => {},           // (message: string) => void：進入 error 狀態時呼叫一次
  onChange = () => {},          // () => void：status 改變時呼叫（給畫面更新狀態文字）
  deps = 瀏覽器預設,             // { mediaDevices, createLandmarker, video, now }
})
  async start(deviceId?: string)   // 開攝影機（第一次也載入 MediaPipe）並開始偵測迴圈；已在跑就先 stop 舊串流
  stop()                           // 關串流、停迴圈；載入中呼叫也要生效
  async switchCamera(deviceId)     // = stop 串流後用新 deviceId 開；不重載模型
  static async listCameras(mediaDevices = navigator.mediaDevices) → [{ deviceId, label }]
  status: { state: 'idle'|'loading'|'ready'|'error', error: string|null, delegate: 'GPU'|'CPU'|null,
            detectsPerSecond: number, detectMs: number, latencyMs: number|null, deviceId: string|null }
  hands: [{ x, y, ratio, owner: 0|1|null }]   // 最近一次偵測到的所有手（x 已鏡像），給預覽
  video                                         // 給預覽 drawImage
```

- `deps` 預設值：`mediaDevices: navigator.mediaDevices`、`video: document.createElement('video')`（`muted`、`playsInline`）、`now: () => performance.now()`、`createLandmarker: async (numHands) => { 動態 import '../../assets/mediapipe/vision_bundle.mjs'，FilesetResolver.forVisionTasks(WASM_DIR)，先 GPU 失敗再 CPU，回傳 { landmarker, delegate } }`。路徑用 `new URL('../../assets/mediapipe/…', import.meta.url).href`，沿用 `tools/offline_test/offline_test.js`。**在 Node 測試裡一律傳入假的 deps**，模組頂層不可以碰 `navigator`／`document`（只在預設參數裡用）
- `getUserMedia` 參數：`{ video: { width: { ideal: 640 }, height: { ideal: 480 }, deviceId: deviceId ? { exact: deviceId } : undefined }, audio: false }`
- 偵測迴圈：`video.requestVideoFrameCallback((nowTs, metadata) => …)`，每次：`landmarker.detectForVideo(video, now())` → 每隻手算 `handPoint`、`pinchRatio(lm, video.videoWidth / video.videoHeight)` → `assignHands(hands, inputs.map(i => i.pinching), config)` → `inputs[p].update(選中的手或 null, now())` → 更新 `hands`（含 owner）、`detectMs`、`detectsPerSecond`（最近 1 秒的次數）；`metadata.captureTime` 存在時 `latencyMs = now() − captureTime`，否則 `null`
- 錯誤對照（`onError` 的訊息，也寫進 `status.error`）：`NotAllowedError` →「攝影機權限被拒絕」、`NotFoundError` →「找不到攝影機」、`NotReadableError` →「攝影機被其他程式佔用」、MediaPipe 載入失敗 →「手勢模型載入失敗：…」、track `ended` →「攝影機中斷」；`OverconstrainedError`（指定的 deviceId 不存在）**不算錯**，改用預設攝影機重開一次
- `detectForVideo` 丟錯：迴圈繼續；第一次丟錯時 `console.error` 並把訊息放進 `status.error`（state 維持 `ready`，不呼叫 `onError`，因為還有機會恢復）
- 每次 `start` 用一個遞增的「啟動編號」：非同步步驟（getUserMedia、模型載入）完成時，如果編號已經不是最新的（中途被 stop 或又 start），就把剛拿到的串流關掉並結束，不開迴圈

- [ ] **Step 1: 寫失敗的測試** `tests/handTracker.test.js`

假物件：
- `fakeTrack()`：`{ stopped:false, stop(){ this.stopped = true }, addEventListener(type, cb){ this.listeners[type] = cb }, listeners:{} }`
- `fakeMedia({ fail, devices })`：`getUserMedia(c)` 記錄呼叫參數、回傳 `{ getTracks: () => [track], getVideoTracks: () => [track] }`；`fail` 可以是 `{ name: 'NotAllowedError' }` 或依 deviceId 決定丟 `OverconstrainedError`；`enumerateDevices()` 回傳 `devices`
- `fakeVideo()`：`srcObject`、`videoWidth 640`、`videoHeight 480`、`play: async () => {}`、`requestVideoFrameCallback(cb)` 把 cb 存起來、`cancelVideoFrameCallback()`；測試用 `video.tick(metadata)` 手動觸發一次
- `fakeLandmarker(resultsOrThrow)`：`createLandmarker: async () => ({ landmarker: { detectForVideo: () => 結果或丟錯 }, delegate: 'GPU' })`

```js
test('start：開攝影機、狀態變 ready、記錄 GPU', ...);
// await t.start() → status.state 'ready'、delegate 'GPU'、getUserMedia 被呼叫一次且 audio 為 false

test('每次偵測把各區選中的手交給對應玩家', ...);
// landmarker 回傳兩隻手：原始 x≈0.8 的（鏡像後 0.2 → 1P）和原始 x≈0.2 的（→ 2P）；video.tick() 後 inputs[0].hand.x≈0.2、inputs[1].hand.x≈0.8；hands 的 owner 分別是 0、1

test('沒有手時兩位玩家都收到 null', ...);

test('start 兩次：舊串流被關掉，只有一個迴圈', ...);
// 第一次的 track.stopped 為 true；video.requestVideoFrameCallback 目前只登記一個 callback

test('載入中呼叫 stop：載入完成後不留串流、不開迴圈', ...);
// 用一個由測試控制的 Promise 卡住 createLandmarker；start() 不 await → stop() → 放行 → track.stopped true、state 'idle'、沒有登記 callback

test('權限被拒：state error、onError 收到「攝影機權限被拒絕」一次', ...);

test('記住的攝影機不存在（OverconstrainedError）→ 改用預設攝影機，不算錯', ...);
// getUserMedia 對 exact deviceId 丟 OverconstrainedError、對不指定的成功 → state 'ready'、onError 沒被呼叫、第二次呼叫沒有 deviceId

test('攝影機中斷（track ended）：state error、onError 收到「攝影機中斷」只一次', ...);
// 觸發 track.listeners.ended() 兩次 → onError 呼叫次數 1

test('MediaPipe 每幀丟錯：迴圈繼續、只記錄一次、state 仍 ready、status.error 有訊息', ...);
// tick 三次 → 每次都重新登記 callback、console.error 只一次（測試裡暫時替換 console.error 計數）

test('captureTime 存在時算延遲，不存在時 latencyMs 為 null', ...);

test('switchCamera：關舊串流、用新 deviceId 開、不重新載入模型', ...);
// createLandmarker 呼叫次數仍 1；第二次 getUserMedia 的 deviceId.exact 是新值

test('listCameras：只列 videoinput', ...);
```

- [ ] **Step 2: 執行，確認失敗**

Run: `node --test tests/`
Expected: `handTracker.test.js` 因檔案不存在失敗，其他通過

- [ ] **Step 3: 實作 `src/input/handTracker.js`**（照 Interfaces 和上面的規則；註解說明「為什麼要啟動編號」「為什麼 OverconstrainedError 不算錯」）

- [ ] **Step 4: 執行，確認通過**

Run: `node --test tests/`
Expected: 全部通過

- [ ] **Step 5: Commit**

```bash
git add src/input/handTracker.js tests/handTracker.test.js
git commit -m "手勢：攝影機、MediaPipe 與偵測迴圈"
```

---

### Task 5: 攝影機預覽

**Files:**
- Create: `src/ui/preview.js`
- Modify: `index.html`（加 `<canvas id="preview">` 和它的 CSS）

**Interfaces:**
- Consumes: Task 4 的 `tracker.video`、`tracker.hands`、`tracker.status`；Task 2 的 `inputs[i].status`
- Produces：`class Preview({ canvas, tracker, inputs, config })`：`show()`（開始自己的 requestAnimationFrame 迴圈並顯示 canvas）、`hide()`（停迴圈、隱藏）

畫面內容照 spec「攝影機預覽」：
- 位置：`position: fixed`、畫面下方中間、寬約 240 CSS 像素（高依 `video.videoWidth/videoHeight`，影像還沒有時用 4:3），`z-index` 高於 `.overlay`，`pointer-events: none`（不擋按鈕）；畫布處理 devicePixelRatio（同 `main.js` 的 `resize()`）
- 影像左右翻轉畫出（`ctx.scale(-1, 1)`）
- 分界線（實線，`gestureBoundary`）、作用範圍上下緣（虛線，`gestureRangeTop`／`Bottom`）
- `tracker.hands`：owner 是 0／1 的手用玩家顏色畫點，該玩家 `status === 'pinch'` 實心、否則空心；owner `null` 的手畫小灰點
- 文字：上方「1P 捏住／放開／找不到手／等待中」「2P …」；下方「GPU・30 次/秒・偵測 12 ms」（`latencyMs` 不是 null 時加「・延遲 45 ms」）；`status.state` 為 `loading` 顯示「載入中…」、`error` 或 `status.error` 有值時顯示錯誤文字
- 玩家顏色沿用 `render.js` 的 `COLORS`（若未 export 就 export 出來）

- [ ] **Step 1: 實作 `Preview` 與 `index.html` 的 canvas／CSS**（這個檔案只能在瀏覽器驗證，沒有自動測試；Task 6 接上後一起驗證）

- [ ] **Step 2: 確認既有測試仍通過**

Run: `node --test tests/`
Expected: 全部通過

- [ ] **Step 3: Commit**

```bash
git add src/ui/preview.js index.html src/ui/render.js
git commit -m "手勢：攝影機預覽"
```

---

### Task 6: 接進遊戲：模式選擇、攝影機選單、退回鍵盤、回開始畫面

**Files:**
- Modify: `src/main.js`、`index.html`、`CLAUDE.md`

**Interfaces:**
- Consumes: `KeyboardInput`（既有）、`GestureInput`、`CombinedInput`、`HandTracker`、`Preview`、`Player.setInput`（既有）
- Produces：使用者看得到的完整流程（無新的 export）

`main.js` 的結構：
- 每位玩家建立 `keyboards[i] = new KeyboardInput(P?_KEYS, …)`（沿用現在的 `keyboardPitches`）、`gestures[i] = new GestureInput()`、`combined[i] = new CombinedInput({ breathFrom: keyboards[i], pitchFrom: gestures[i] })`
- `let mode = 'gesture'`；`setMode(m)`：`players[i].setInput(m === 'gesture' ? combined[i] : keyboards[i])`；手勢 → `tracker.start(記住的 deviceId)`、`preview.show()`；鍵盤 → `tracker.stop()`、`preview.hide()`（切回鍵盤就關攝影機）；更新說明卡文字和單選按鈕狀態
- `tracker` 的 `onError(message)`：`setMode('keyboard')`；開始畫面的狀態列顯示「失敗：{message}，已改用鍵盤」；若開始畫面已隱藏（遊戲中或結算），在畫面上方顯示同樣訊息的提示約 3 秒（`index.html` 加一個 `#toast`）
- `tracker` 的 `onChange`：更新開始畫面的狀態列（「載入中…」／「準備好了（GPU）」／錯誤）
- 攝影機選單 `#cameraSelect`：`HandTracker.listCameras()` 的結果 ≥ 2 支才顯示；第一次 `ready` 後再列一次（拿到權限才有名稱）；選了就 `tracker.switchCamera(id)` 並存 `localStorage['ensemble.cameraId']`；啟動時讀這個值傳給 `tracker.start`
- `hide(el, button)` 改成 `el.hidden = true; document.activeElement?.blur();`（Review Focus 1）
- 結算畫面加 `#btnTitle`「回開始畫面」：隱藏結算、顯示開始畫面（不重新整理頁面，模式選擇保留）
- 開始畫面加「音高：○手勢 ○鍵盤」（`<input type="radio" name="pitchMode">`）、`#cameraSelect`（預設 `hidden`）、`#gestureStatus` 狀態列；說明卡依模式換文字：手勢 →「右手捏住 拇指＋食指，上下移動調音高」＋原本的吹氣鍵，鍵盤 → 原本的文字
- 「開始」在 `loading` 時也能按（不用額外處理：手勢還沒好時 `GestureInput` 回傳 active false，畫面顯示「找不到手」）

- [ ] **Step 1: 實作 `main.js` 與 `index.html` 的修改**

- [ ] **Step 2: 自動測試仍通過**

Run: `node --test tests/`
Expected: 全部通過

- [ ] **Step 3: 瀏覽器驗證（無視窗 Chrome，從專案根目錄的伺服器開 `index.html`）**

用 Chrome 參數 `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`（假攝影機、自動允許權限）：
- 開頁面 → 狀態列在幾秒內變成「準備好了（GPU 或 CPU）」，預覽出現在畫面下方中間，有假攝影機的畫面、分界線、上下虛線、偵測數字
  Expected: Console 沒有錯誤；攝影機選單不顯示（只有一支假攝影機）
- 按「開始」→ 兩位玩家的圓點旁都顯示「找不到手」（假畫面裡沒有手）；按住空白鍵，1P 圓點不會變實心（active false 不算吹氣）
- 遊戲中在 Console 對 `tracker.video.srcObject.getVideoTracks()[0]` 呼叫 `stop()` 並手動觸發 `ended`（`dispatchEvent(new Event('ended'))`）→ 畫面上方提示「手勢失敗，已改用鍵盤：攝影機中斷」，「找不到手」消失，W／S 可以控制 1P、這一局繼續（為了在 Console 拿到 tracker，`main.js` 在開發時把 `tracker` 掛到 `window.__tracker`，註解說明用途）
- 再開一次頁面，用 CDP `Browser.setPermission({ name: 'videoCapture' }, 'denied')` 拒絕攝影機 → 狀態列顯示「失敗：攝影機權限被拒絕，已改用鍵盤」，選項變成鍵盤，按開始後 W／S 能玩
- 開始後焦點檢查：先點「鍵盤」選項再點回「手勢」，按「開始」，按 ↓ 三次 → 選項沒有改變（`document.querySelector('[name=pitchMode]:checked').value` 仍是 `gesture`）
- 完整玩完一局 → 結算畫面有「回開始畫面」，點了回到開始畫面、選擇保留

- [ ] **Step 4: 更新 `CLAUDE.md`「目前進度」**：遊戲本體完成到「手勢控制音高（吹氣仍是鍵盤）」，設計文件路徑 `docs/superpowers/specs/2026-12-18-gesture-pitch-design.md`；後續步驟順序寫成「接麥克風吹氣 → 聲音 → 形狀層 → 角色」（使用者已同意先做手勢；麥克風與聲音的先後由使用者之後決定，這裡照 spec 的「不做的事」寫「麥克風下一步再接」）

- [ ] **Step 5: Commit**

```bash
git add src/main.js index.html CLAUDE.md
git commit -m "手勢接進遊戲：模式選擇、攝影機選單、失敗退回鍵盤、回開始畫面"
```

---

## 使用者實機驗證（執行者在最後交給使用者）

- Mac Chrome：兩人站好，看預覽確認各自的手在自己那一區；捏住上下移動、放開停住、手離開鏡頭顯示「找不到手」；記下預覽上的「每秒次數、偵測 ms、延遲 ms」
- 手勢太難命中時：先調 `gestureRangeTop／Bottom`（縮小範圍＝手移動更少）和 `pitchTolerance`
- 現場 Windows（報告前一天）：同樣的數字、GPU 或 CPU；用手機慢動作同時拍手和螢幕量真正的延遲
