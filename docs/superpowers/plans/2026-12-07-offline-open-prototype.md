# 離線開啟原型（方案 A）實作計畫

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做一張檢查表網頁，驗證「GitHub Pages ＋ service worker 離線快取」在斷網、重開 Chrome 後，能不能載入 ES 模組、MediaPipe，並記住麥克風／攝影機權限。

**Architecture:** `tools/offline_test/` 放測試頁（`index.html`）、主程式 ES 模組（`offline_test.js`）和 service worker（`sw.js`）。MediaPipe 檔案放 `assets/mediapipe/`，由 service worker 在安裝時整批存入快取，之後一律先讀快取。

**Tech Stack:** 純 HTML／JavaScript（ES modules）、Service Worker／Cache Storage API、MediaPipe `@mediapipe/tasks-vision` 1.3.0、`getUserMedia`。

**Spec:** `docs/superpowers/specs/2026-12-07-offline-open-design.md`

## Global Constraints

- 純 HTML、JavaScript（ES modules），不使用框架、不加打包工具、不裝 npm
- 程式註解、畫面文字都用繁體中文
- 只支援 Chrome／Edge
- 不可以依賴 CDN 或網路載入：所有檔案都在 repo 裡，用相對路徑
- MediaPipe 版本固定 `@mediapipe/tasks-vision` 1.3.0；模型 `hand_landmarker.task`（float16）
- 專案沒有測試框架，驗證方式是本機伺服器＋瀏覽器手動檢查（加上 `curl` 檢查檔案有被提供）

## Review Focus

1. **第一次開啟時頁面還沒被 service worker 接管**：使用者會以為快取失敗。頁面要明講「第一次開啟，快取完成後請重新整理一次」。→ Task 3 Step 4 驗證
2. **快取清單上有一個檔案 404**：`cache.addAll` 會整批失敗，service worker 裝不起來。頁面要顯示錯誤訊息，不能看起來像「什麼都沒發生」。→ Task 3 Step 5 驗證
3. **攝影機或麥克風被拒絕、或沒接**：檢查項目顯示 ❌ 和原因（錯誤名稱），頁面其他部分照常運作。→ Task 2 Step 4 驗證
4. **改了檔案但瀏覽器還在用舊快取**：先讀快取的副作用。版本號常數 `CACHE_VERSION` 改了以後，舊快取要被刪掉。→ Task 3 Step 6 驗證
5. **Shift＋重新整理（強制重新整理）會跳過 service worker**：離線時這樣做會打不開。頁面說明區要寫「離線測試時只用一般重新整理」。→ Task 3 Step 3 寫入說明

---

### Task 1：把 MediaPipe 檔案放進專案

**Files:**
- Create: `assets/mediapipe/vision_bundle.mjs`
- Create: `assets/mediapipe/wasm/vision_wasm_internal.js`
- Create: `assets/mediapipe/wasm/vision_wasm_internal.wasm`
- Create: `assets/mediapipe/hand_landmarker.task`
- Create: `assets/mediapipe/LICENSE`（Apache 2.0，從套件包複製）
- Create: `assets/mediapipe/README.md`（版本、來源網址、更新方法）

**Interfaces:**
- Produces：上面這些路徑，Task 2、Task 3 用相對路徑引用

說明：`FilesetResolver.forVisionTasks(路徑)` 預設只會抓 `vision_wasm_internal.js` 和 `.wasm`（已讀過 1.3.0 原始碼確認），所以 `vision_wasm_module_internal.*`、`.cjs`、`.map` 都不需要。

- [ ] **Step 1：下載並解開套件包到暫存資料夾**

來源：`https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-1.3.0.tgz`
模型：`https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task`

- [ ] **Step 2：只複製上面列出的檔案到 `assets/mediapipe/`，寫 README**

- [ ] **Step 3：確認檔案大小**

Run: `ls -l assets/mediapipe assets/mediapipe/wasm`
Expected：`vision_bundle.mjs` 約 155 KB、`vision_wasm_internal.wasm` 約 14.9 MB、`hand_landmarker.task` 7819105 bytes

- [ ] **Step 4：確認本機伺服器給的 MIME 類型正確**（ES 模組要求 JavaScript 類型，wasm 串流載入要求 `application/wasm`）

Run: `python3 -m http.server 8000` 在背景跑，然後
`curl -sI localhost:8000/assets/mediapipe/vision_bundle.mjs | grep -i content-type`
`curl -sI localhost:8000/assets/mediapipe/wasm/vision_wasm_internal.wasm | grep -i content-type`
Expected：`text/javascript`（或 `application/javascript`）和 `application/wasm`。如果不對，記錄下來並在 Task 2 的說明區寫出替代啟動方式。

- [ ] **Step 5：Commit**

```bash
git add assets/mediapipe
git commit -m "加入 MediaPipe tasks-vision 1.3.0 與手部模型檔"
```

---

### Task 2：檢查表測試頁（還沒有 service worker）

**Files:**
- Create: `tools/offline_test/index.html`（版面、樣式、使用說明，風格沿用 `tools/mic_test.html`）
- Create: `tools/offline_test/offline_test.js`（ES 模組，所有檢查邏輯）

**Interfaces:**
- Consumes：`../../assets/mediapipe/vision_bundle.mjs` 的 `FilesetResolver`、`HandLandmarker`
- Produces：`offline_test.js` 匯出給 Task 3 擴充的函式
  - `setItem(id: string, ok: boolean | null, text: string): void`（`null` 代表「進行中／未知」）
  - 檢查項目的 DOM id：`chk-online`、`chk-sw`、`chk-module`、`chk-mediapipe`、`chk-perm`、`chk-media`、`chk-cache`、`chk-persist`

檢查項目（每項一列，前面 ✅／❌／⏳）：

| id | 內容 | 這個 Task 的行為 |
|---|---|---|
| `chk-online` | `navigator.onLine`，並監聽 `online`／`offline` 事件即時更新 | 實作 |
| `chk-sw` | 頁面是否由 service worker 提供 | 先顯示「尚未加入」 |
| `chk-module` | ES 模組有沒有載入 | HTML 預設寫「❌ ES 模組沒有載入」，`offline_test.js` 一執行就改成 ✅ |
| `chk-mediapipe` | 建立 `HandLandmarker`（`runningMode: 'VIDEO'`、`numHands: 2`、`delegate: 'GPU'`），顯示花了幾毫秒；失敗顯示錯誤訊息 | 實作 |
| `chk-perm` | `navigator.permissions.query` 查 `microphone`、`camera`，顯示 granted／prompt／denied，並監聽 `change` | 實作 |
| `chk-media` | 按鈕「開啟麥克風＋攝影機」：`getUserMedia({ audio: true, video: true })`，攝影機畫面顯示在 `<video>`，每個畫面用 `detectForVideo` 偵測，顯示「偵測到 N 隻手」；麥克風顯示即時音量條證明有收到聲音 | 實作 |
| `chk-cache` | 快取裡的檔案與總大小 | 先顯示「尚未加入」 |
| `chk-persist` | `navigator.storage.persist()` 是否核准（降低快取被瀏覽器自動清掉的機會） | 先顯示「尚未加入」 |

`chk-persist` 是規格沒寫、我加的：規格提到「快取被清掉」的風險，這個 API 是瀏覽器提供的對應手段，順便測。

- [ ] **Step 1：寫 `index.html`**：檢查表、`<video>`、按鈕、說明區（怎麼用、本機怎麼開、看到 ❌ 時要截圖紀錄區給我）、紀錄區 `#log`

- [ ] **Step 2：寫 `offline_test.js`**：依上表實作；每個非同步檢查各自 try/catch，一項失敗不影響其他項

- [ ] **Step 3：本機連網驗證**

Run：`python3 -m http.server 8000`（專案根目錄），Chrome 開 `http://localhost:8000/tools/offline_test/`
Expected：`chk-online` ✅、`chk-module` ✅、`chk-mediapipe` ✅（顯示毫秒數）、`chk-perm` 顯示狀態；按按鈕允許後，`chk-media` 顯示手的數量會隨舉手改變、音量條會動

- [ ] **Step 4：拒絕權限驗證**（Review Focus 3）

在網址列左邊的權限設定把攝影機改成「封鎖」，重新整理再按按鈕
Expected：`chk-media` ❌ 顯示 `NotAllowedError`，`chk-mediapipe` 等其他項目不受影響

- [ ] **Step 5：Commit**

```bash
git add tools/offline_test/index.html tools/offline_test/offline_test.js
git commit -m "離線測試頁：檢查表、MediaPipe、麥克風與攝影機"
```

---

### Task 3：Service worker 離線快取

**Files:**
- Create: `tools/offline_test/sw.js`
- Modify: `tools/offline_test/offline_test.js`（註冊 service worker、填 `chk-sw`、`chk-cache`、`chk-persist`）
- Modify: `tools/offline_test/index.html`（說明區加離線測試步驟）

**Interfaces:**
- Consumes：Task 1 的檔案路徑、Task 2 的 `setItem` 與 DOM id
- Produces：`sw.js` 內的常數
  - `CACHE_VERSION = 'offline-test-v1'`（快取名稱，改檔案時手動加一）
  - `PRECACHE_URLS`：相對於 `sw.js` 的路徑陣列：`'./'`、`'./index.html'`、`'./offline_test.js'`、`'../../assets/mediapipe/vision_bundle.mjs'`、`'../../assets/mediapipe/wasm/vision_wasm_internal.js'`、`'../../assets/mediapipe/wasm/vision_wasm_internal.wasm'`、`'../../assets/mediapipe/hand_landmarker.task'`

service worker 行為：
- `install`：開 `CACHE_VERSION` 快取，`addAll(PRECACHE_URLS)`，成功後 `skipWaiting()`
- `activate`：刪掉名稱不是 `CACHE_VERSION` 的快取，然後 `clients.claim()`
- `fetch`：只處理同源的 GET；先查快取（`ignoreSearch: true`），有就回傳；沒有才走網路
- 安裝失敗時用 `postMessage` 或頁面端的 `registration.installing` 狀態把錯誤顯示在 `chk-sw`

頁面端：
- `navigator.serviceWorker.register('./sw.js')`
- `chk-sw`：`navigator.serviceWorker.controller` 存在 → ✅「由離線快取提供」；不存在但正在安裝 → ⏳「第一次開啟，快取完成後請重新整理一次」；安裝失敗 → ❌ 加錯誤訊息
- `chk-cache`：用 `caches.open(CACHE_VERSION)` 列出每個檔案與大小（讀 `blob().size`），顯示總計；頁面要知道 `CACHE_VERSION`，所以把它放在 `offline_test.js` 和 `sw.js` 各一份，並在兩邊註解寫「兩處要一起改」
- `chk-persist`：呼叫 `navigator.storage.persist()`，顯示核准與否；另顯示 `navigator.storage.estimate()` 的已用空間

- [ ] **Step 1：寫 `sw.js`**

- [ ] **Step 2：在 `offline_test.js` 加註冊與三個檢查項**

- [ ] **Step 3：`index.html` 說明區加離線測試步驟**，包含：「離線測試時只用一般重新整理，不要按 Shift＋重新整理」（Review Focus 5）

- [ ] **Step 4：第一次開啟驗證**（Review Focus 1）

開發者工具 → Application → Storage → Clear site data，然後重新整理
Expected：`chk-sw` ⏳ 提示重新整理；再重新整理一次後 ✅，`chk-cache` 列出 7 個檔案、總計約 23 MB

- [ ] **Step 5：快取清單出錯驗證**（Review Focus 2）

暫時把 `PRECACHE_URLS` 其中一項改成不存在的檔名、`CACHE_VERSION` 改成 `v-broken`，清除網站資料後重新整理
Expected：`chk-sw` ❌ 並顯示安裝失敗原因。驗證完把兩處改回來

- [ ] **Step 6：改版本號驗證**（Review Focus 4）

把兩處 `CACHE_VERSION` 改成 `offline-test-v2`，重新整理兩次
Expected：Application → Cache Storage 只剩 `offline-test-v2`。驗證完改回 `v1`（或保留 v2，兩處一致即可）

- [ ] **Step 7：本機離線驗證**

開發者工具 → Network → 勾 Offline，一般重新整理；再關掉這個分頁、重開 `http://localhost:8000/tools/offline_test/`
Expected：`chk-online` ❌（離線）、其他項目全部 ✅；按按鈕可開麥克風＋攝影機並偵測到手

- [ ] **Step 8：真正斷網驗證**：把伺服器停掉（Ctrl+C）並關 Wi-Fi，重開 Chrome 再開同一個網址
Expected：同 Step 7

- [ ] **Step 9：Commit**

```bash
git add tools/offline_test
git commit -m "離線測試頁：加入 service worker 離線快取"
```

---

### Task 4：部署到 GitHub Pages 並實測

**Files:** 無新檔案

- [ ] **Step 1：使用者確認本機測試沒問題後**，把分支合併回 `main` 並 push

- [ ] **Step 2：使用者在 GitHub 開啟 Pages**：Settings → Pages → Source 選 `Deploy from a branch`，Branch 選 `main`、資料夾 `/ (root)`

- [ ] **Step 3：確認部署完成**

Run：`curl -sI https://dot0427.github.io/ensemble-accident/tools/offline_test/ | head -1`
Expected：`HTTP/2 200`（剛開啟可能要等一兩分鐘）

- [ ] **Step 4：使用者在 Mac 上實測**：連網開 `https://dot0427.github.io/ensemble-accident/tools/offline_test/` → 重新整理一次 → 按按鈕允許權限 → 關 Wi-Fi → 關掉 Chrome 重開 → 開同一個網址
Expected：全部 ✅（`chk-online` 除外），`chk-perm` 兩項都是 granted，按按鈕時**不再跳權限視窗**

- [ ] **Step 5：記錄結果**：把 Mac 上的結果寫進 spec 文件最後一節「實測結果」，Windows 欄位留給報告前一天填
