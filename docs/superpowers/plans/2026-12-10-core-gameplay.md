# 第 1 步：能玩的核心（鍵盤版）實作計畫

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 兩位玩家用鍵盤演奏《小星星》，音符依「有吹氣＋音高對準」亮起，結算顯示各自命中率和吐槽。

**Architecture:** 判定、譜面、玩家、鍵盤輸入都是不碰畫面的 ES 模組，用 `node --test` 測；`game.js` 負責時鐘（`AudioContext.currentTime`）和每幀流程，`render.js` 只負責畫 Canvas，`main.js` 把 DOM、輸入、遊戲接起來。

**Tech Stack:** 純 HTML／JavaScript（ES modules）、Canvas 2D、Web Audio（只用時鐘）、Node.js 內建 `node:test`／`node:assert`。

**Spec:** `docs/superpowers/specs/2026-12-10-core-gameplay-design.md`

## Global Constraints

- 純 HTML、JavaScript（ES modules）、Canvas，不用框架、不加打包工具、不新增套件、不加 `package.json`
- 註解和畫面文字用繁體中文；程式要讓沒用過 React 的人看得懂
- 只支援 Chrome／Edge
- 判定（`judge.js`）、玩家（`player.js`）不可以直接讀鍵盤或 DOM；輸入來源是任何有 `read()` 回傳 `{ breath: 0–100, pitch: 0–1, active: boolean }` 的物件
- 遊戲時鐘＝`audioContext.currentTime`
- 所有可調數值集中在 `src/game/config.js` 的 `CONFIG`
- 同樣的操作，60 Hz 和 144 Hz 的命中率差距要在 1% 內
- 測試指令：專案根目錄執行 `node --test`（Node 26 會自動把含 `import` 的 `.js` 當 ES 模組）

## Review Focus

1. **2P 按 Enter 時，焦點還停在「開始」或「再玩一次」按鈕上**：瀏覽器會把 Enter 當成點按鈕，遊戲中途重開。預期：遊戲中 Enter 只代表吹氣。→ Task 5 Step 4 手動驗證
2. **按住按鍵時切換視窗（alt-tab）**：瀏覽器收不到 keyup，按鍵卡住、一直吹氣或音高一直跑。預期：視窗失去焦點時全部放開。→ Task 3 測試 `blur releases all keys`
3. **按住按鍵時作業系統送出的自動重複 keydown**：預期音高速度不變、吹氣狀態不閃爍。→ Task 3 測試 `key auto-repeat does not change speed`
4. **再玩一次**：上一局的亮區段和狀態要清空，第二局命中率不能被第一局影響。→ Task 3 測試 `reset clears previous game`
5. **遊戲中切到別的分頁再回來**：`AudioContext` 時間照走，回來時一幀跨好幾秒。預期：只補算最多 `maxDt`（0.1 秒），歌曲照常往下走或進結算，不當機。→ Task 3 測試 `long gap credits at most maxDt`

---

### Task 1：設定與譜面

**Files:**
- Create: `src/game/config.js`
- Create: `src/game/chart.js`
- Test: `tests/chart.test.js`

**Interfaces:**
- Produces:
  - `CONFIG`（`config.js`）：`{ leadIn: 2, barX: [0.3, 0.7], pitchTolerance: 0.06, breathThreshold: 50, maxDt: 0.1, keyboardPitchSpeed: 3, midiLow: 58, midiHigh: 71, endPadding: 1 }`，每個欄位一行繁中註解說明單位
  - `TWINKLE`（`chart.js`）：`{ title: '小星星', bpm: 90, parts: [notes, notes] }`，音符 `{ start: 拍, length: 拍, midi }`
  - `beatsToSeconds(beats: number, bpm: number): number`
  - `midiToPitch(midi: number, low = CONFIG.midiLow, high = CONFIG.midiHigh): number`（0–1）
  - `buildTimedNotes(part, bpm): Array<{ start: 秒, end: 秒, pitch: 0–1, midi }>`（依 start 排序）
  - `songDuration(timedNotes): number`（最後一個音符的 end，秒）

《小星星》C 大調（C=60 D=62 E=64 F=65 G=67 A=69），四分音符 `length: 0.8`、二分音符 `length: 1.8`：

```
拍 0–7   C C G G A A G(二分)     拍 8–15  F F E E D D C(二分)
拍 16–23 G G F F E E D(二分)     拍 24–31 G G F F E E D(二分)
拍 32–39 C C G G A A G(二分)     拍 40–47 F F E E D D C(二分)
```

- [ ] **Step 1：開分支**

Run: `git checkout -b core-gameplay`

- [ ] **Step 2：寫失敗的測試 `tests/chart.test.js`**

```js
test('TWINKLE 有 42 個音符，兩個聲部相同', () => {
  assert.equal(TWINKLE.parts[0].length, 42);
  assert.deepEqual(TWINKLE.parts[0], TWINKLE.parts[1]);
  assert.deepEqual(TWINKLE.parts[0][0], { start: 0, length: 0.8, midi: 60 });
  assert.deepEqual(TWINKLE.parts[0][6], { start: 6, length: 1.8, midi: 67 });
  assert.deepEqual(TWINKLE.parts[0][41], { start: 46, length: 1.8, midi: 60 });
});
test('beatsToSeconds', () => { assert.equal(beatsToSeconds(3, 90), 2); });
test('midiToPitch 範圍兩端與中間', () => {
  assert.equal(midiToPitch(58), 0);
  assert.equal(midiToPitch(71), 1);
  assert.ok(Math.abs(midiToPitch(60) - 2 / 13) < 1e-9);
});
test('buildTimedNotes 換成秒並排序', () => {
  const n = buildTimedNotes(TWINKLE.parts[0], 90);
  assert.ok(Math.abs(n[1].start - 2 / 3) < 1e-9);
  assert.ok(Math.abs(n[1].end - (2 / 3 + 0.8 * 2 / 3)) < 1e-9);
  assert.ok(Math.abs(songDuration(n) - 47.8 * 2 / 3) < 1e-9);
});
```

- [ ] **Step 3：執行，確認失敗**

Run: `node --test`
Expected: FAIL（找不到 `../src/game/chart.js`）

- [ ] **Step 4：實作 `config.js`、`chart.js`**

- [ ] **Step 5：執行，確認通過**

Run: `node --test`
Expected: 4 個測試全部 pass

- [ ] **Step 6：Commit**

```bash
git add src/game/config.js src/game/chart.js tests/chart.test.js
git commit -m "遊戲核心：設定與小星星譜面"
```

---

### Task 2：判定

**Files:**
- Create: `src/game/judge.js`
- Test: `tests/judge.test.js`

**Interfaces:**
- Consumes：Task 1 的 timed notes 格式、`CONFIG`
- Produces：
  - `STATE = { IDLE: 'idle', HIT: 'hit', WRONG_TIMING: 'wrongTiming', MISS: 'miss' }`
  - `findCurrentNote(notes, t): number`（`start ≤ t < end` 的索引，沒有回傳 `-1`）
  - `isBlowing(input, config): boolean`（`active && breath ≥ breathThreshold`）
  - `isOnPitch(input, note, config): boolean`（`|input.pitch − note.pitch| ≤ pitchTolerance`）
  - `classify(input, note | null, config): STATE 值`（依 spec 判定表；`note` 是時間 `t` 的當前音符）
  - `judgeFrame(notes, input, tPrev, t, config): { state, lit: Array<{ noteIndex, from, to }> }`
  - `addLitInterval(intervals: Array<[from, to]>, from, to): Array<[from, to]>`（回傳新陣列，和最後一段相接或重疊就合併）
  - `hitRate(notes, litByNote: Array<Array<[from, to]>>): number`（0–1）

`judgeFrame` 的演算法（這是讓命中率不受 FPS 影響的關鍵）：
```
state = classify(input, notes[findCurrentNote(notes, t)] ?? null, config)
lit = []
若 isBlowing(input)：
  對每個和 [tPrev, t) 有交集的音符 note（索引 i）：
    若 isOnPitch(input, note)：lit.push({ noteIndex: i, from: max(tPrev, note.start), to: min(t, note.end) })
```
也就是說，這一幀的輸入當作在整段 `[tPrev, t)` 都成立，跨過音符開頭或結尾的那一幀，只算在音符範圍內的部分。

- [ ] **Step 1：寫失敗的測試 `tests/judge.test.js`**

```js
const C = { ...CONFIG };
const note = { start: 1, end: 2, pitch: 0.5 };
const blowOn = { breath: 100, pitch: 0.5, active: true };

test('classify 四種狀態', () => {
  assert.equal(classify(blowOn, note, C), STATE.HIT);
  assert.equal(classify(blowOn, null, C), STATE.WRONG_TIMING);
  assert.equal(classify({ ...blowOn, pitch: 0.57 }, note, C), STATE.WRONG_TIMING);
  assert.equal(classify({ ...blowOn, breath: 0 }, note, C), STATE.MISS);
  assert.equal(classify({ ...blowOn, breath: 0, pitch: 0.9 }, note, C), STATE.MISS); // 漏吹不管音高
  assert.equal(classify({ ...blowOn, breath: 0 }, null, C), STATE.IDLE);
});
test('門檻剛好 50 算吹氣；active=false 當作沒吹', () => {
  assert.equal(classify({ ...blowOn, breath: 50 }, note, C), STATE.HIT);
  assert.equal(classify({ ...blowOn, active: false }, note, C), STATE.MISS);
});
test('judgeFrame 跨過音符開頭只算音符內', () => {
  assert.deepEqual(judgeFrame([note], blowOn, 0.9, 1.1, C).lit, [{ noteIndex: 0, from: 1, to: 1.1 }]);
});
test('judgeFrame 跨過音符結尾只算到結尾', () => {
  const r = judgeFrame([note], blowOn, 1.95, 2.05, C);
  assert.equal(r.lit.length, 1);
  assert.ok(Math.abs(r.lit[0].to - 2) < 1e-9);
});
test('judgeFrame 兩個音符只算音高對到的那個', () => {
  const notes = [note, { start: 2, end: 3, pitch: 0.9 }];
  const r = judgeFrame(notes, blowOn, 1.9, 2.1, C);
  assert.deepEqual(r.lit.map(x => x.noteIndex), [0]);
});
test('addLitInterval 相接合併、分開保留', () => {
  assert.deepEqual(addLitInterval([[1, 1.1]], 1.1, 1.2), [[1, 1.2]]);
  assert.deepEqual(addLitInterval([[1, 1.1]], 1.3, 1.4), [[1, 1.1], [1.3, 1.4]]);
});
test('hitRate', () => {
  const notes = [{ start: 0, end: 1 }, { start: 2, end: 3 }];
  assert.equal(hitRate(notes, [[[0, 0.5]], []]), 0.25);
});
test('60 Hz 和 144 Hz 命中率差距在 1% 內', () => {
  // 完美玩家：每一幀把音高設成時間 t 的當前音符（沒有就維持上一個），一直吹氣
  // 從 t=0 模擬到 songDuration，分別用 dt=1/60 和 dt=1/144，累加 lit 後算 hitRate
  // assert：兩者都 > 0.97，且差距 < 0.01
});
```
（最後一個測試的模擬迴圈由實作者寫，規則如註解）

- [ ] **Step 2：執行，確認失敗**

Run: `node --test`
Expected: judge 的測試 FAIL（找不到模組），chart 的測試仍然 pass

- [ ] **Step 3：實作 `judge.js`**

- [ ] **Step 4：執行，確認通過**

Run: `node --test`
Expected: 全部 pass

- [ ] **Step 5：Commit**

```bash
git add src/game/judge.js tests/judge.test.js
git commit -m "遊戲核心：判定（命中、吹錯時機、漏吹、待機）與命中率"
```

---

### Task 3：玩家與鍵盤輸入

**Files:**
- Create: `src/game/player.js`
- Create: `src/input/keyboard.js`
- Test: `tests/player.test.js`、`tests/keyboard.test.js`

**Interfaces:**
- Consumes：Task 2 的 `judgeFrame`、`addLitInterval`、`hitRate`、`STATE`；`CONFIG`
- Produces：
  - `class Player`（`player.js`）
    - `constructor(index: 0 | 1, input)`
    - 屬性：`index`、`input`、`last`（最近一次 `read()` 的結果，初始 `{ breath: 0, pitch: 0.5, active: true }`）、`state`（初始 `STATE.IDLE`）、`lit: Array<Array<[from, to]>>`
    - `setInput(input): void`（執行中換輸入來源）
    - `reset(noteCount: number): void`（清空 `lit` 成 `noteCount` 個空陣列、`state` 回 IDLE）
    - `update(notes, tPrev, t, config): void`：先 `tPrev = max(tPrev, t − config.maxDt)`，呼叫一次 `input.read()` 存到 `last`，再 `judgeFrame`，把 lit 用 `addLitInterval` 加進 `this.lit[noteIndex]`，更新 `state`
    - `hitRate(notes): number`
  - `class KeyboardInput`（`keyboard.js`）
    - `constructor(keys: { up, down, blow }, { target = window, now = () => performance.now(), speed = CONFIG.keyboardPitchSpeed } = {})`
    - `read(): { breath, pitch, active: true }`
    - 匯出常數 `P1_KEYS = { up: 'w', down: 's', blow: ' ' }`、`P2_KEYS = { up: 'ArrowUp', down: 'ArrowDown', blow: 'Enter' }`

`KeyboardInput` 的規則：
- 比對 `event.key` 時，單一字母不分大小寫（`'W'` 也算 `'w'`）
- 對應到的按鍵 `preventDefault()`（避免捲動網頁、避免 Enter 點到按鈕）
- 音高用「推進到現在」的方式計算：任何按鍵狀態改變前、以及每次 `read()` 時，先用**舊的**按鍵狀態把音高推進到 `now()`：`pitch += (上 − 下) × speed × 經過秒數`，限制在 0–1。初始音高 0.5
- `target` 收到 `blur` 時，所有按鍵視為放開

測試時用 Node 內建的 `EventTarget` 當 `target`，用可控制的假時鐘當 `now`；送出 `new Event('keydown', { cancelable: true })` 並用 `Object.defineProperty(e, 'key', { value: 'w' })` 設定按鍵。

- [ ] **Step 1：寫失敗的測試 `tests/keyboard.test.js`**

```js
test('初始狀態', () => { assert.deepEqual(kb.read(), { breath: 0, pitch: 0.5, active: true }); });
test('按住空白鍵吹氣、放開停止', () => { down(' '); assert.equal(kb.read().breath, 100); up(' '); assert.equal(kb.read().breath, 0); });
test('按住 w 0.1 秒音高 +0.3', () => { down('w'); clock += 100; assert.ok(Math.abs(kb.read().pitch - 0.8) < 1e-9); });
test('大寫 W 也有效、s 往下、限制在 0–1', () => { /* W 按 1 秒 → 1；s 按 1 秒 → 0 */ });
test('key auto-repeat does not change speed', () => {
  down('w'); clock += 50; down('w'); clock += 50; down('w');
  assert.ok(Math.abs(kb.read().pitch - 0.8) < 1e-9);
});
test('blur releases all keys', () => { down(' '); down('w'); target.dispatchEvent(new Event('blur')); clock += 100; const r = kb.read(); assert.equal(r.breath, 0); assert.ok(Math.abs(r.pitch - 0.5) < 1e-9); });
test('對應的按鍵會 preventDefault，其他按鍵不會', () => { assert.equal(down(' ').defaultPrevented, true); assert.equal(down('x').defaultPrevented, false); });
```
（`down(key)`／`up(key)` 是測試裡的小工具：建立事件、dispatch、回傳事件）

- [ ] **Step 2：寫失敗的測試 `tests/player.test.js`**

```js
// 假輸入：read() 回傳 this.value
test('update 記錄亮區段並更新狀態', () => { /* note {start:1,end:2,pitch:0.5}，輸入吹氣對準，update(0.95,1.05) → lit[0] 是 [[1,1.05]]，state 是 HIT */ });
test('long gap credits at most maxDt', () => { /* note {start:0,end:10}，update(0, 5) → lit[0] 是 [[4.9, 5]] */ });
test('reset clears previous game', () => { /* update 後 reset(1) → lit 是 [[]]，state 是 IDLE，hitRate 是 0 */ });
test('setInput 之後改讀新的輸入來源', () => { /* 換成沒吹氣的輸入，update → state 是 MISS */ });
```

- [ ] **Step 3：執行，確認失敗**

Run: `node --test`
Expected: keyboard、player 測試 FAIL，其他 pass

- [ ] **Step 4：實作 `keyboard.js`、`player.js`**

- [ ] **Step 5：執行，確認通過**

Run: `node --test`
Expected: 全部 pass

- [ ] **Step 6：Commit**

```bash
git add src/game/player.js src/input/keyboard.js tests/player.test.js tests/keyboard.test.js
git commit -m "遊戲核心：玩家物件與鍵盤輸入"
```

---

### Task 4：畫面換算與吐槽

**Files:**
- Create: `src/ui/render.js`
- Create: `src/ui/roast.js`
- Test: `tests/render.test.js`、`tests/roast.test.js`

**Interfaces:**
- Consumes：`CONFIG`、`STATE`、timed notes、`Player`
- Produces：
  - `timeToX(time, t, playerIndex, width, config): number`：1P `x = barX[0]·W − (time − t)·v`，2P `x = barX[1]·W + (time − t)·v`，其中 `v = barX[0]·W / leadIn`（兩人同速）
  - `pitchToY(pitch, height): number`：pitch 1 → `0.2·H`，pitch 0 → `0.8·H`，線性
  - `drawFrame(ctx, { width, height }, { notesByPlayer, players, t, config }): void`：畫偵測條、中線（碰撞區）、音符（灰底，`players[i].lit` 的區段用該玩家亮色疊上）、玩家音高點（吹氣時放大）、左右上角即時命中率。1P 只畫 `x ≤ 0.5·W` 的部分，2P 只畫 `x ≥ 0.5·W`
  - `ROASTS = { excellent: [...], good: [...], poor: [...], disaster: [...] }`（每段至少 3 句，暫定文字）
  - `pickRoast(rate, random = Math.random): string`：`≥ 0.8` excellent、`≥ 0.5` good、`≥ 0.2` poor、其他 disaster

- [ ] **Step 1：寫失敗的測試**

```js
// render.test.js（W=1000、leadIn=2）
assert.equal(timeToX(12, 10, 0, 1000, CONFIG), 0);     // 2 秒後才到 → 在左邊緣
assert.equal(timeToX(10, 10, 0, 1000, CONFIG), 300);   // 正在偵測條
assert.equal(timeToX(12, 10, 1, 1000, CONFIG), 1000);  // 2P 從右邊緣
assert.equal(timeToX(10, 10, 1, 1000, CONFIG), 700);
assert.equal(pitchToY(1, 1000), 200); assert.equal(pitchToY(0, 1000), 800); assert.equal(pitchToY(0.5, 1000), 500);
// roast.test.js：邊界 0.8 / 0.79 / 0.5 / 0.2 / 0.19 各自落在 excellent / good / good / poor / disaster 的陣列裡
```

- [ ] **Step 2：執行，確認失敗**

Run: `node --test`
Expected: render、roast 測試 FAIL

- [ ] **Step 3：實作 `roast.js`、`render.js`**（`drawFrame` 不寫自動測試，Task 5 用瀏覽器驗證）

- [ ] **Step 4：執行，確認通過**

Run: `node --test`
Expected: 全部 pass

- [ ] **Step 5：Commit**

```bash
git add src/ui tests/render.test.js tests/roast.test.js
git commit -m "遊戲核心：畫面座標換算、繪圖與吐槽"
```

---

### Task 5：遊戲流程與頁面

**Files:**
- Create: `src/game/game.js`
- Create: `src/main.js`
- Create: `index.html`
- Modify: `CLAUDE.md`（「目前進度與執行方式」）

**Interfaces:**
- Consumes：前面所有模組
- Produces：
  - `class Game`（`game.js`）：`constructor({ canvas, chart, config, players, onFinish })`；`async start()`（建立或 `resume()` AudioContext、記下開始時間、`players[i].reset(...)`、開始 `requestAnimationFrame` 迴圈）；`songTime()` ＝ `ctx.currentTime − 開始時間 − leadIn`；每幀 `players[i].update(notes[i], 上一幀 songTime, 這一幀 songTime, config)`、`drawFrame(...)`；`songTime() > songDuration + endPadding` 時停止迴圈並呼叫 `onFinish(rates: number[])`
  - `main.js`：建立兩個 `KeyboardInput`（`P1_KEYS`、`P2_KEYS`）和兩個 `Player`，處理 canvas 尺寸（`devicePixelRatio`、視窗縮放）、開始畫面與結算畫面的顯示切換
  - `index.html`：全螢幕 canvas；開始畫面（標題、兩位玩家的按鍵說明、「開始」按鈕）；結算畫面（兩人命中率百分比、各一句吐槽、「再玩一次」按鈕）；配色沿用測試頁

- [ ] **Step 1：實作 `game.js`、`main.js`、`index.html`**

切換畫面時把按鈕所在的區塊設成 `display: none`，並對按鈕呼叫 `blur()`，避免 Enter 觸發按鈕（Review Focus 1）。

- [ ] **Step 2：執行全部測試，確認沒有壞掉**

Run: `node --test`
Expected: 全部 pass

- [ ] **Step 3：瀏覽器驗證基本流程**

Run：專案根目錄 `python3 -m http.server 8000`，Chrome 開 `http://localhost:8000/`
Expected：開始畫面 → 按「開始」→ 2 秒後第一個音符抵達偵測條；1P 按住空白鍵並用 W／S 對準，音符亮起；放開或沒對準，音符維持灰色；一個音符可以一半亮一半灰；約 34 秒後進入結算，顯示兩人命中率和吐槽；「再玩一次」重新開始，命中率從 0 開始

- [ ] **Step 4：瀏覽器驗證 Review Focus 1、5**

- 按「開始」後，2P 按住 Enter：遊戲不重開，2P 的點有吹氣的樣子；結算後在「再玩一次」出現時按 Enter 不會誤觸（按鈕被點才重開）
- 遊戲中切到別的分頁 5 秒再回來：遊戲繼續或正常進結算，沒有錯誤訊息（開發者工具 Console 沒有紅字）

- [ ] **Step 5：更新 `CLAUDE.md`「目前進度與執行方式」**

加上：遊戲入口 `index.html`（專案根目錄啟動伺服器後開 `http://localhost:8000/`）、自動測試指令 `node --test`、目前完成到「第 1 步：鍵盤版核心」、設計文件路徑

- [ ] **Step 6：Commit**

```bash
git add src/game/game.js src/main.js index.html CLAUDE.md
git commit -m "遊戲核心：遊戲流程、開始與結算畫面"
```
