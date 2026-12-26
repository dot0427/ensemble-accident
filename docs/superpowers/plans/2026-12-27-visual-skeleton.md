# 畫面骨架 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把遊戲畫面改成美術規格書的骨架：16:9 舞台、左右兩個靜態人物、灰色連續曲線題目（滑音、休止斷開），判定改成沿著同一條曲線取樣。

**Architecture:** 新增純計算的 `src/game/track.js`（音符 → 片段＋滑音，`sampleTrack` 取樣），判定、玩家、畫面全部改用它，所以「畫的」和「判定的」是同一條曲線。新增純計算的 `src/ui/layout.js`（16:9 舞台、人物擺放），`main.js` 負責載入人物圖和設定畫布位置，`render.js` 只負責畫。

**Tech Stack:** 純 HTML、JavaScript ES modules、Canvas 2D、Node 內建測試（`node --test tests/`）。

**Spec:** `docs/superpowers/specs/2026-12-27-visual-skeleton-design.md`

## Global Constraints

- 不用框架、不加打包工具、不新增套件或外部依賴；人物圖放在專案的 `assets/characters/`，不可以從網路載入
- 註解、畫面文字、commit 訊息用繁體中文；使用者要看得懂每一段程式
- 判定只認得輸入層的 `{ breath, pitch, active }`；**核心規則不變**：有吹氣、而且音高點在容許範圍內碰到題目才亮
- 亮的區段只會增加或合併，不會被之後的失誤刪掉
- 測試指令：`NODE_OPTIONS= node --test tests/`（這個 shell 要加 `NODE_OPTIONS=`；一定要加 `tests/`）
- 每個 task 結束時遊戲都要能在瀏覽器裡跑（`python3 -m http.server 8000`，開 `http://localhost:8000/`）
- 新的數值：`chartRestGap: 0.3`、`leadIn: 3`、`barX: [0.22, 0.78]`、`pitchTolerance: 0.10`、`characterHeight: 0.62`、`characterFootY: 0.96`、小星星 `bpm: 72`、底色 `#FAF4F1`
- 在分支 `visual-skeleton` 上做，不直接改 main

## Review Focus

1. 兩個音的空隙「剛好」等於 `chartRestGap`（例如 1.3 − 1.0 在浮點數是 0.30000000000000004）→ 仍然算同一個片段，不會因為浮點誤差斷開（Task 1 測）
2. 一幀橫跨片段結尾和休止 → 亮的區段只到片段結尾，休止那段不算進分子也不算進分母（Task 2 測）
3. 人物圖還沒載入完成或載入失敗 → 畫面照常畫、不丟例外，只是沒有人物（Task 5 測）
4. 視窗被縮到很小或寬高是 0（最小化）→ `fitStage` 不回傳 NaN 或負數（Task 4 測）
5. 再玩一次 → 上一局的亮區段清乾淨，片段數正確（Task 2 測）

---

### Task 1: 連續曲線 `track.js`

**Files:**
- Create: `src/game/track.js`
- Create: `tests/track.test.js`
- Modify: `src/game/config.js`（加 `chartRestGap`）
- 一起 commit：`docs/superpowers/specs/2026-12-27-visual-skeleton-design.md`、`docs/superpowers/plans/2026-12-27-visual-skeleton.md`

**Interfaces:**
- Consumes: `buildTimedNotes` 的輸出 `Array<{ start, end, pitch, midi }>`（秒為單位、依開始時間排序）
- Produces:
  - `buildTrack(timedNotes, config = CONFIG) → { segments: Array<{ start: number, end: number, notes: Array<{ start, end, pitch }> }> }`
  - `sampleTrack(track, t) → number | null`
  - `trackDuration(track) → number`

- [ ] **Step 0: 開分支**

```bash
git checkout -b visual-skeleton
```

- [ ] **Step 1: 寫失敗的測試 `tests/track.test.js`**

測試用的音符（都用 `config = { ...CONFIG, chartRestGap: 0.3 }`）：

```js
const A = { start: 0, end: 1, pitch: 0.2 };
const joined = [A, { start: 1.17, end: 2, pitch: 0.6 }];   // 空隙 0.17 秒 → 滑音
const split  = [A, { start: 1.5,  end: 2, pitch: 0.6 }];   // 空隙 0.5 秒 → 休止
const near = (a, b) => Math.abs(a - b) < 1e-9;
```

測試（名稱 → 斷言）：
- `空隙 ≤ chartRestGap 接成同一個片段` → `buildTrack(joined).segments.length === 1`，片段 `start 0`、`end 2`、`notes.length 2`
- `空隙剛好等於 chartRestGap 也接在一起（浮點誤差）` → 音符 `{0,1}`、`{1.3,2}` → 1 個片段
- `空隙 > chartRestGap 斷成兩個片段` → `buildTrack(split).segments.length === 2`，第二段 `start 1.5`
- `音的中間取樣 ＝ 音高` → `sampleTrack(track(joined), 0.5) === 0.2`、`sampleTrack(…, 1.5) === 0.6`
- `滑音區起點是前一個音、正中間是平均、終點是後一個音` → `t=1` 得 0.2；`t=1.085` 近似 0.4；`t=1.17` 得 0.6
- `滑音是 S 形：前四分之一還很接近前一個音` → `t = 1 + 0.17 × 0.25` 的值 `< 0.2 + 0.4 × 0.25`（smoothstep 在 u=0.25 是 0.15625）
- `同音相鄰的滑音區是平的` → 兩個 pitch 0.3 的音中間空隙取樣 `=== 0.3`
- `休止中、第一個音之前、最後一個音之後都是 null` → `split` 的 `t=1.25`、`t=-0.1`、`t=2`（結尾不算）、`t=5` 都是 `null`
- `trackDuration 是最後一個片段的結尾` → `trackDuration(buildTrack(split)) === 2`
- `沒有音符 → 沒有片段、長度 0、取樣 null` → `buildTrack([])` 的 `segments` 是 `[]`、`trackDuration` 是 0、`sampleTrack(…, 0)` 是 `null`

- [ ] **Step 2: 跑測試確認失敗**

Run: `NODE_OPTIONS= node --test tests/track.test.js`
Expected: FAIL（找不到 `../src/game/track.js`）

- [ ] **Step 3: 實作 `src/game/track.js`，`config.js` 加 `chartRestGap: 0.3`**

- `config.js` 加在 `endPadding` 下面：`chartRestGap: 0.3, // 兩個音的空隙超過幾秒算休止（曲線斷開）；不超過就用滑音接起來`
- `buildTrack`：依序走音符，`下一個.start − 目前片段最後一個音.end <= config.chartRestGap + 1e-9` 就併進目前片段，否則開新片段；片段的 `start` ＝ 第一個音的 `start`，`end` ＝ 最後一個音的 `end`
- `sampleTrack`：找 `start ≤ t < end` 的片段，沒有就回傳 `null`；在片段裡找 t 落在哪個音（回傳那個音的 pitch）或哪兩個音之間的空隙（滑音）：

```js
// u：在滑音區裡走了幾成（0 → 1）；smoothstep 讓起點、終點的斜率都是 0，曲線是平滑的 S 形
const u = (t - a.end) / (b.start - a.end);
return a.pitch + (b.pitch - a.pitch) * (3 * u * u - 2 * u * u * u);
```

- 檔頭註解說明：曲線只依時間決定高度，畫面和判定都呼叫 `sampleTrack`，所以兩者不可能不一致

- [ ] **Step 4: 跑測試確認通過**

Run: `NODE_OPTIONS= node --test tests/`
Expected: 全部 PASS（原本 123 個＋新的）

- [ ] **Step 5: Commit**

```bash
git add src/game/track.js src/game/config.js tests/track.test.js docs/superpowers/specs/2026-12-27-visual-skeleton-design.md docs/superpowers/plans/2026-12-27-visual-skeleton.md
git commit -m "畫面骨架：連續曲線（片段、滑音、休止）"
```

---

### Task 2: 判定、玩家、遊戲、畫面改用曲線

這個 task 要一次改完 judge → player → game → render，否則遊戲會在中間壞掉。

**Files:**
- Modify: `src/game/judge.js`、`src/game/player.js`、`src/game/game.js`、`src/ui/render.js`
- Test: `tests/judge.test.js`、`tests/player.test.js`、`tests/render.test.js`

**Interfaces:**
- Consumes: Task 1 的 `buildTrack`、`sampleTrack`、`trackDuration`
- Produces:
  - `judge.js`：`STATE`、`isBlowing(input, config)`（不變）、`isOnPitch(input, target: number|null, config) → boolean`（target 是 null 時 false）、`classify(input, target: number|null, config) → STATE`、`judgeFrame(track, input, tPrev, t, config) → { state, lit: Array<{ segmentIndex, from, to }> }`、`addLitInterval`（不變）、`hitRate(track, litBySegment) → 0–1`。**刪掉** `findCurrentNote`
  - `Player`：`reset(segmentCount)`、`update(track, tPrev, t, config)`、`hitRate(track)`、`lit[片段索引] = [[開始秒, 結束秒], …]`
  - `Game`：`this.tracksByPlayer`；`drawFrame` 的狀態改成 `{ tracksByPlayer, players, t, config }`；`onFinish` 照樣收到 `[0–1, 0–1]`
  - `render.js`：`visibleTimeRange(t, config) → [t0, t1]`（新的匯出）；`drawFrame(ctx, view, { tracksByPlayer, players, t, config })`

- [ ] **Step 1: 改寫 `tests/judge.test.js`（先寫測試）**

用 `C = { ...CONFIG, pitchTolerance: 0.1, chartRestGap: 0.3 }`。曲線：

```js
const glide = buildTrack([{ start: 0, end: 1, pitch: 0.2 }, { start: 1.2, end: 2, pitch: 0.6 }], C); // 一個片段 [0, 2)
const rest  = buildTrack([{ start: 0, end: 1, pitch: 0.5 }, { start: 2, end: 3, pitch: 0.5 }], C);   // 兩個片段，中間休止
```

測試（名稱 → 斷言）：
- `classify 四種狀態` → `classify(吹, 0.5)` HIT；`classify(吹, 0.8)` WRONG_TIMING；`classify(吹, null)` WRONG_TIMING；`classify(不吹, 0.5)` MISS；`classify(不吹, null)` IDLE
- `門檻剛好 50 算吹氣；active=false 當作沒吹`（保留原本的）
- `滑音區中間，音高等於插值就命中` → `judgeFrame(glide, {breath:100,pitch:0.4,active:true}, 1.09, 1.1, C).state === HIT`
- `滑音區中間，音高停在前一個音就是吹錯時機` → 同上但 `pitch 0.2` → WRONG_TIMING，`lit` 是 `[]`
- `休止中吹氣是吹錯時機、不吹是待機` → `rest` 在 `t=1.5`
- `片段中不吹是漏吹` → `rest` 在 `t=0.5`，breath 0 → MISS
- `一幀跨過片段結尾，只亮到結尾（最後一幀不會漏掉）` → `judgeFrame(rest, 吹 0.5, 0.9, 1.2)`：`state` 是 WRONG_TIMING（t=1.2 在休止），但 `lit` 是 `[{ segmentIndex: 0, from: 0.9, to: 1 }]`
- `一幀跨兩個片段，分成兩段記` → `judgeFrame(rest, 吹 0.5, 0.9, 2.1)` 的 `lit` 是 `[{segmentIndex:0, from:0.9, to:1}, {segmentIndex:1, from:2, to:2.1}]`
- `沒吹氣就不亮` → `lit` 是 `[]`
- `addLitInterval`（保留原本的）
- `hitRate 的分母包含滑音區` → `hitRate(glide, [[[0, 1]]]) === 0.5`
- `hitRate 不算休止` → `hitRate(rest, [[[0, 1]], []]) === 0.5`
- `60 Hz 和 144 Hz 命中率差距在 1% 內`：`simulatePerfect` 改成用 `buildTrack(buildTimedNotes(TWINKLE.parts[0], TWINKLE.bpm), C)`，完美玩家的 pitch ＝ `sampleTrack(track, t)`（是 null 就沿用上一個），斷言不變（> 0.97、差距 < 0.01）

- [ ] **Step 2: 改寫 `tests/player.test.js`**

全部的 `notes` 改成 `buildTrack([...], CONFIG)`，`p.reset(1)` 改成 `p.reset(track.segments.length)`，斷言照舊；另外加：
- `亮區段不會被之後的失誤蓋掉` → 先命中 `[1, 1.05)`，再用 `pitch 0.9` update `[1.05, 1.1)`，`p.lit[0]` 還是 `[[1, 1.05]]`
- `再玩一次：reset 依片段數清空` → 兩個片段的曲線，命中後 `reset(2)`，`p.lit` 是 `[[], []]`

- [ ] **Step 3: 改 `tests/render.test.js`**

- 「找不到手」測試改成傳 `tracksByPlayer: [track, track]`（`track = buildTrack(buildTimedNotes(TWINKLE.parts[0], TWINKLE.bpm))`），`lit: [[], [], …]`（依片段數）
- 新增 `visibleTimeRange：題目從邊緣進來到中央消失` → 用 `{ ...CONFIG, leadIn: 2, barX: [0.3, 0.7] }`：`visibleTimeRange(10, cfg)` 是 `[10 − 2 × (0.5 − 0.3) / 0.3, 12]`（近似比較）

- [ ] **Step 4: 跑測試確認失敗**

Run: `NODE_OPTIONS= node --test tests/`
Expected: judge、player、render 的新測試 FAIL（`judgeFrame` 還在讀 notes、`visibleTimeRange` 不存在）

- [ ] **Step 5: 實作 `judge.js`、`player.js`**

- `judgeFrame`：`state = classify(input, sampleTrack(track, t), config)`。亮的區段：有吹氣時，對每個和 `[tPrev, t)` 有交集（`from < to`）的片段，取**這個片段在這一幀裡最後一刻**的高度 `sampleTrack(track, Math.min(t, seg.end - 1e-9))`，對準了就記 `{ segmentIndex, from, to }`
  - 為什麼不是只看 t：t 已經走進休止時，片段最後那一小段會整段漏掉（舊程式用「每個音符各自比音高」解決同一個問題，這裡是同樣的做法）。檔頭註解要寫這個理由
- `hitRate`：分母 ＝ 所有片段 `end − start` 的總和
- 檔頭的「名詞」註解改成 track／segment
- `player.js` 只改名稱和註解（notes → track、noteIndex → segmentIndex）

- [ ] **Step 6: 實作 `game.js`、`render.js`**

- `game.js`：`this.tracksByPlayer = chart.parts.map(part => buildTrack(buildTimedNotes(part, chart.bpm), config))`；`duration` 用 `trackDuration`；`reset(this.tracksByPlayer[i].segments.length)`；`update`、`hitRate`、`drawFrame` 都改傳曲線
- `render.js`：
  - `visibleTimeRange(t, config)`：`[t − config.leadIn × (0.5 − config.barX[0]) / config.barX[0], t + config.leadIn]`（從左邊緣 x=0 到中央；2P 左右對稱，範圍一樣）
  - 刪掉 `drawNote`，改成 `drawTrack(ctx, track, lit, playerIndex, t, view, thickness, config)`：每個片段和可見範圍取交集，沿時間每 1/60 秒取樣一次 `sampleTrack`（最後一點補在結尾），用 `timeToX`、`pitchToY` 連成一條線；`lineWidth = thickness`、`lineCap = 'round'`、`lineJoin = 'round'`，灰色 `COLORS.noteGray`；再把這個片段的每段亮區段（也和可見範圍取交集）用同樣的方法、玩家顏色再畫一次
  - 取樣時 `t` 剛好等於片段 `end` 會得到 null：取樣點用 `Math.min(time, end − 1e-6)`
  - 保留每位玩家只畫自己半邊的裁切；`drawHitRate` 改用 `player.hitRate(track)`

- [ ] **Step 7: 跑測試確認通過**

Run: `NODE_OPTIONS= node --test tests/`
Expected: 全部 PASS

- [ ] **Step 8: 瀏覽器快速確認**

開 `http://localhost:8000/`，鍵盤模式玩幾秒：灰色變成連續曲線、音和音之間有滑音、按住吹氣對準會亮，Console 沒有錯誤（版面、人物還是舊的）

- [ ] **Step 9: Commit**

```bash
git add src/game/judge.js src/game/player.js src/game/game.js src/ui/render.js tests/judge.test.js tests/player.test.js tests/render.test.js
git commit -m "畫面骨架：判定、玩家、畫面改用連續曲線"
```

---

### Task 3: 譜面和速度（72 BPM、休止、偵測條位置、容許誤差）

**Files:**
- Modify: `src/game/chart.js`、`src/game/config.js`
- Test: `tests/chart.test.js`、`tests/render.test.js`

**Interfaces:**
- Consumes: Task 1 的 `buildTrack`
- Produces: `TWINKLE.bpm === 72`；每句最後一個音長 1 拍；`CONFIG.leadIn 3`、`barX [0.22, 0.78]`、`pitchTolerance 0.10`

- [ ] **Step 1: 改測試**

- `tests/chart.test.js`：
  - `TWINKLE 有 42 個音符…`：`parts[0][6]` 改成 `{ start: 6, length: 1, midi: 67 }`、`parts[0][41]` 改成 `{ start: 46, length: 1, midi: 60 }`，另加 `TWINKLE.bpm === 72`
  - `buildTimedNotes…songDuration`：`songDuration(n)` 改成 `47 × 2/3`（bpm 90 是測試自己傳的，不變）
  - 新增 `小星星變成 6 個片段（每句一個）` → `buildTrack(buildTimedNotes(TWINKLE.parts[0], TWINKLE.bpm), CONFIG).segments.length === 6`
- `tests/render.test.js` 的 `timeToX` 兩個測試改成新數值：1P `timeToX(13, 10, 0, 1000, CONFIG) === 0`、`timeToX(10, 10, 0, 1000, CONFIG)` 近似 220；2P 是 1000 和近似 780（名稱裡的 30%／70% 改成 22%／78%）

- [ ] **Step 2: 跑測試確認失敗**

Run: `NODE_OPTIONS= node --test tests/`
Expected: 上面改過的測試 FAIL

- [ ] **Step 3: 實作**

- `chart.js`：`H` 從 1.8 改成 1，註解改成「二分音符（每句最後一個音）只吹 1 拍，後面空 1 拍當休止：換氣，畫面上也看得到斷開」；`Q` 的註解改成「留 0.2 拍空隙，現在變成兩個音之間的滑音」；`bpm: 72`（註解：美術規格書 60–75 BPM）
- `config.js`：`leadIn: 3`（規格書「預告約 3 秒」）、`barX: [0.22, 0.78]`（偵測條＝樂器出口的位置，往外移讓色塊有空間長到中央）、`pitchTolerance: 0.10`（規格書「±10% 全行程」，也是灰線粗度）；註解寫上這個 spec 的路徑

- [ ] **Step 4: 跑測試確認通過**

Run: `NODE_OPTIONS= node --test tests/`
Expected: 全部 PASS（如果鍵盤或其他測試因為 `pitchTolerance` 變了而失敗，表示那個測試直接用了 CONFIG 的值：改成在測試裡寫死它需要的容許誤差，並在 ledger 記一條 Ruling）

- [ ] **Step 5: Commit**

```bash
git add src/game/chart.js src/game/config.js tests/chart.test.js tests/render.test.js
git commit -m "畫面骨架：小星星 72 BPM、每句留休止、偵測條外移、容許誤差 0.10"
```

---

### Task 4: 16:9 舞台

**Files:**
- Create: `src/ui/layout.js`、`tests/layout.test.js`
- Modify: `src/main.js`（`resize`）、`index.html`（`#stage` 定位、底色）、`src/ui/render.js`（`COLORS.paper`）

**Interfaces:**
- Produces: `fitStage(windowWidth, windowHeight) → { x, y, width, height }`

- [ ] **Step 1: 寫失敗的測試 `tests/layout.test.js`**

- `16:9 視窗剛好填滿` → `fitStage(1920, 1080)` 是 `{ x: 0, y: 0, width: 1920, height: 1080 }`
- `比較寬的視窗：左右補空白、置中` → `fitStage(2560, 1080)` 是 `{ x: 320, y: 0, width: 1920, height: 1080 }`
- `比較高的視窗：上下補空白、置中` → `fitStage(1024, 768)` 是 `{ x: 0, y: 96, width: 1024, height: 576 }`
- `寬高是 0 不會出現 NaN` → `fitStage(0, 0)` 是 `{ x: 0, y: 0, width: 0, height: 0 }`

- [ ] **Step 2: 跑測試確認失敗**

Run: `NODE_OPTIONS= node --test tests/layout.test.js`
Expected: FAIL（找不到 `../src/ui/layout.js`）

- [ ] **Step 3: 實作**

- `layout.js`：`width = Math.min(windowWidth, windowHeight × 16 / 9)`、`height = width × 9 / 16`、置中；檔頭註解說明這個檔案只做純計算
- `main.js` 的 `resize`：用 `fitStage(innerWidth, innerHeight)`，畫布的 `style.left/top/width/height` 設成舞台的值，實際像素照樣乘 `devicePixelRatio`，`game.setView(stage.width, stage.height)`
- `index.html`：`#stage { position:absolute; }`；`--paper` 改成 `#FAF4F1`（開始、結算畫面的底色也跟著變成同一個米白，舞台外的空白也是這個顏色）
- `render.js`：`COLORS.paper = '#FAF4F1'`（註解：從角色設定圖的背景取色）

- [ ] **Step 4: 跑測試確認通過**

Run: `NODE_OPTIONS= node --test tests/`
Expected: 全部 PASS

- [ ] **Step 5: 瀏覽器確認**

視窗拉成很寬、很高：舞台維持 16:9 不變形，空白處是同樣的米白；開始畫面、攝影機預覽照常蓋在整個視窗上

- [ ] **Step 6: Commit**

```bash
git add src/ui/layout.js tests/layout.test.js src/main.js index.html src/ui/render.js
git commit -m "畫面骨架：固定 16:9 舞台、底色改成設定圖的米白"
```

---

### Task 5: 人物圖和連接線

**Files:**
- Create: `assets/characters/`（6 張圖＋`README.md`）
- Modify: `src/ui/layout.js`（加 `placeCharacter`）、`src/game/config.js`、`src/ui/render.js`、`src/game/game.js`、`src/main.js`
- Test: `tests/layout.test.js`、`tests/render.test.js`

**Interfaces:**
- Consumes: Task 4 的 `layout.js`
- Produces:
  - `placeCharacter({ imageWidth, imageHeight, outlet: { x, y }, mirror }, barRatio, view: { width, height }, config) → { x, y, width, height, outletX, outletY }`
  - `CONFIG.characterHeight 0.62`、`CONFIG.characterFootY 0.96`、`CONFIG.characters: [{ src, outlet: { x, y }, mirror }, …]`（[1P, 2P]）
  - `Game.setCharacters(list)`；`drawFrame` 的狀態多一個 `characters: Array<{ image, outlet, mirror } | null>`（可以省略，預設 `[]`）

- [ ] **Step 1: 複製圖檔**

```bash
mkdir -p assets/characters
cp ~/Downloads/男全身1.png assets/characters/recorder-player.png
cp ~/Downloads/女全身1.png assets/characters/sax-player.png
cp ~/Downloads/男全身2.png assets/characters/recorder-player-front.png
cp ~/Downloads/女全身2.png assets/characters/sax-player-front.png
cp ~/Downloads/男表情.png assets/characters/recorder-faces.png
cp ~/Downloads/女表情.png assets/characters/sax-faces.png
```

`assets/characters/README.md`：來源（美術的角色設定圖，使用者 2026-12-27 去背）、每張的原檔名和用途（這一步只用 `recorder-player.png`、`sax-player.png`；表情圖留給「判定回饋」那一步）、出口座標記在 `config.js` 的 `characters`、換圖時要重新量出口

- [ ] **Step 2: 寫失敗的測試**

`tests/layout.test.js`，用 `view = { width: 1600, height: 900 }`、`cfg = { characterHeight: 0.62, characterFootY: 0.96 }`、`man = { imageWidth: 328, imageHeight: 774, outlet: { x: 232, y: 155 }, mirror: false }`：
- `placeCharacter：出口剛好落在偵測條上、腳底在 characterFootY` → `placeCharacter(man, 0.22, view, cfg)`：`outletX` 近似 352；`y + height` 近似 864；`height` 近似 558；`width` 近似 `328 × 558 / 774`；`x + 232 × 558 / 774` 近似 352；`outletY` 近似 `y + 155 × 558 / 774`
- `placeCharacter：翻轉時用翻過來的出口位置` → `{ ...man, mirror: true }` 放在 0.78：`outletX` 近似 1248；`x + (328 − 232) × 558 / 774` 近似 1248

`tests/render.test.js`（`fakeCtx` 加記錄 `drawImage` 的呼叫次數）：
- `人物圖載入好了才畫` → `characters` 傳兩個 `{ image: { complete: true, naturalWidth: 328, naturalHeight: 774 }, outlet: {x:232,y:155}, mirror }` → `drawImage` 2 次
- `人物圖還沒載入或載入失敗就不畫，也不出錯` → 一個 `complete: false`、一個 `naturalWidth: 0`、再加一個 `null` → `drawImage` 0 次、不丟例外；`characters` 省略也不丟例外

- [ ] **Step 3: 跑測試確認失敗**

Run: `NODE_OPTIONS= node --test tests/`
Expected: 新測試 FAIL（`placeCharacter` 不存在、`drawImage` 0 次）

- [ ] **Step 4: 實作**

- `config.js` 加（註解寫：出口是原圖的像素座標、翻轉前；第一版是 Claude 看圖估的，瀏覽器驗證時對準樂器再微調）：

```js
characterHeight: 0.62,   // 人物高度（舞台高的比例），兩人一樣高
characterFootY: 0.96,    // 人物腳底的位置（舞台高的比例）
characters: [
  { src: 'assets/characters/recorder-player.png', outlet: { x: 232, y: 155 }, mirror: false }, // 1P：直笛下端
  { src: 'assets/characters/sax-player.png',      outlet: { x: 240, y: 245 }, mirror: true },  // 2P：薩克斯風喇叭口，翻轉成面向左
],
```

- `layout.js` 的 `placeCharacter`：`height = characterHeight × view.height`、`scale = height / imageHeight`、`width = imageWidth × scale`；出口在圖裡的水平位置 `mirror ? (imageWidth − outlet.x) × scale : outlet.x × scale`；`x = barRatio × view.width − 那個位置`；`y = characterFootY × view.height − height`；`outletX = barRatio × view.width`；`outletY = y + outlet.y × scale`
- `render.js`：圖層照 spec（底色 → 偵測條和中央虛線 → 人物 → 灰色曲線 → 亮的片段 → 連接線 → 音高點 → 文字）。人物：`image` 存在、`complete` 而且 `naturalWidth > 0` 才畫；`mirror` 時用 `ctx.save()`、`translate(x + width, y)`、`scale(-1, 1)` 再 `drawImage(image, 0, 0, width, height)`。連接線：從 `(outletX, outletY)` 到音高點 `(barX × 寬, pitchToY(pitch))`，`quadraticCurveTo` 的控制點在兩點中間、往中央偏 `0.03 × 寬`，玩家顏色、`lineWidth 3`；人物圖沒載入時連接線也不畫
- `game.js`：`this.characters = []`、`setCharacters(list) { this.characters = list; }`，`drawFrame` 的狀態加 `characters: this.characters`
- `main.js`：依 `CONFIG.characters` 各建一個 `new Image()`（`src` 設成設定的路徑），`onerror` 時 `console.warn('人物圖載入失敗：' + src)`；建好就 `game.setCharacters(…)`（`render.js` 每幀檢查 `complete`，所以不用等載入完）

- [ ] **Step 5: 跑測試確認通過**

Run: `NODE_OPTIONS= node --test tests/`
Expected: 全部 PASS

- [ ] **Step 6: 瀏覽器確認、微調出口**

1920×1080 和 1280×720：男生在左、女生在右（翻轉後面向中間），直笛下端、薩克斯風喇叭口對準偵測條，連接線從那裡連到音高點。沒對準就改 `config.js` 的 `outlet` 再看一次。Network 分頁的人物圖都是 200、Console 沒有錯誤

- [ ] **Step 7: Commit**

```bash
git add assets/characters src/ui/layout.js src/game/config.js src/ui/render.js src/game/game.js src/main.js tests/layout.test.js tests/render.test.js
git commit -m "畫面骨架：左右人物圖（2P 翻轉）、樂器出口到音高點的連接線"
```

---

### Task 6: 文件和整體驗證

**Files:**
- Modify: `CLAUDE.md`、`.gitignore`

- [ ] **Step 1: 更新 `CLAUDE.md`「目前進度與執行方式」**

- 遊戲本體多一句：完成「畫面骨架」（16:9、左右人物、灰色連續曲線、沿曲線判定），設計見 `docs/superpowers/specs/2026-12-27-visual-skeleton-design.md`
- 畫面方向：畫面照美術的《BEND THE NOTE 開發規格書》，音高控制和聲音照本文件；規格書裡的搖桿、D／← 按鍵、「不要 Web Audio」都不採用；名稱還沒定案，不改名
- 後續步驟改成：聲音 → 判定回饋 → 色塊生長 → 雙人融合（使用者 2026-12-27 定的順序）；軟糖人物先不做。做聲音時要再檢查一次麥克風門檻
- 加一行：人物圖在 `assets/characters/`（來源見裡面的 README），樂器出口座標在 `config.js` 的 `characters`
- 「可調數值」那句補上：題目曲線（`chartRestGap`）、版面（`barX`、`leadIn`、`character…`）

- [ ] **Step 2: `.gitignore` 加 `.superpowers/`**（視覺草圖和計畫執行的暫存資料夾）

- [ ] **Step 3: 全部測試**

Run: `NODE_OPTIONS= node --test tests/`
Expected: 全部 PASS

- [ ] **Step 4: 瀏覽器整體驗證**（spec「測試 → 瀏覽器驗證」整份跑一次）

鍵盤、手勢、麥克風三種輸入都玩一局：曲線從人物背後往中間走、滑音平滑、每句結尾斷開、對準會亮且亮的片段跟著曲線走到中央消失、結算命中率合理、攝影機預覽和麥克風設定畫面照常、Console 沒有錯誤

- [ ] **Step 5: Commit**

```bash
git add CLAUDE.md .gitignore
git commit -m "文件：畫面骨架完成、畫面照美術規格書、新的步驟順序"
```
