# 離線開啟方式原型（方案 A：GitHub Pages ＋ 離線快取）設計

日期：2026-12-07

## 為什麼要做

現場是一台 Windows 電腦，網路狀況未知，而且只有報告前一天能碰到。要找一個**當天步驟最少、出錯好救**的開啟方式。這個原型用來實測方案 A 能不能用，結果決定之後的專案結構。

## 方案比較（已選 A）

| 方案 | 優點 | 缺點 | 結論 |
|---|---|---|---|
| A. GitHub Pages ＋ 離線快取（service worker） | 當天只要開書籤；https 網址，權限應該記得住 | 前一天要連網一次（現場網路或手機熱點）；有人清瀏覽資料快取就沒了 | **先做這個** |
| B. 單一 HTML 放 USB | 完全不需網路 | 每次可能要按允許；要寫打包腳本；20 MB 以上 | 備案，A 測完再決定要不要做 |
| C. Chrome 啟動參數 | — | 要建捷徑、先關掉所有 Chrome，在別人電腦上太麻煩 | 排除 |
| D. 本機伺服器 | 三個問題都消失 | 要看現場電腦有沒有 Python，前一天才知道 | 只當前一天的臨時救援 |

## 要驗證的問題

1. 連網開過一次後，**斷網**、甚至**關掉 Chrome 再開**，網頁還能打開嗎？
2. 離線時 ES 模組、MediaPipe 的 wasm 和模型檔都能從快取載入嗎？
3. 麥克風和攝影機的權限，允許一次之後會被記住嗎？離線時還能用嗎？

## 原型內容

- 位置：`tools/offline_test/`（`index.html`、一個測試用 ES 模組、`sw.js`）
- MediaPipe 檔案放 `assets/mediapipe/`，之後正式遊戲直接沿用
- 測試頁是一張檢查表，每項顯示 ✅／❌ 和說明：
  1. 目前是否連網、頁面是不是由 service worker 提供
  2. ES 模組能不能載入
  3. MediaPipe Hand Landmarker 能不能建立
  4. 麥克風、攝影機的權限狀態（`navigator.permissions.query`），加一個按鈕實際開啟麥克風＋攝影機，攝影機畫面上顯示偵測到幾隻手
  5. 快取裡有哪些檔案、總大小
- service worker：安裝時把清單上的檔案全部存進快取；之後一律先讀快取。改檔案後要改版本號才會更新（會在程式註解寫清楚）

## 測試步驟

1. Mac 上用 `python3 -m http.server` 開 localhost，用 Chrome 開發者工具的 Offline 模式測
2. push 到 GitHub Pages，連網開一次 → 關 Wi-Fi → 重新整理、關掉 Chrome 再開
3. 報告前一天在現場 Windows 電腦重複步驟 2

## 需要你同意的外部依賴

- `@mediapipe/tasks-vision` 1.3.0（從 npm 下載套件包，只取 `vision_bundle.mjs` 和 wasm 檔）
- `hand_landmarker.task` 模型檔（Google 官方，約 7–8 MB）
- 不需要安裝 npm，用 `curl` 下載後放進 repo

## 不做的事

- 方案 B（單一 HTML）
- 任何遊戲邏輯、打包工具
- service worker 的自動更新機制（原型只用手動改版本號）

## 我沒驗證過的事

- service worker 快取跟 `getUserMedia` 一起用，離線時權限會不會被記住
- Windows Chrome 上的表現
- GitHub Pages 的部署設定要在網頁上手動開（Settings → Pages → 選 main 分支），這一步要你自己做

## 實測結果

網址：<https://dot0427.github.io/ensemble-accident/tools/offline_test/>（`main` 分支、GitHub Pages 由 `/ (root)` 部署）

| 環境 | 日期 | 結果 |
|---|---|---|
| Mac／Chrome 158（自動測試，headless） | 2026-12-07 | 連網開啟並重新整理後頁面由快取提供；模擬離線重新整理全部 ✅；快取 7 個檔案、22.2 MB。假裝置自動允許權限，所以**不代表**權限有被記住 |
| Mac／Chrome（使用者手動） | 2026-12-10 | 使用者回報照測試步驟全部符合：連網開啟、選「造訪網站時允許」、加書籤 → 關 Wi-Fi、完全關掉 Chrome 重開 → 頁面打得開、MediaPipe 和手部偵測正常、不再跳權限視窗 |
| 現場 Windows 電腦 | （報告前一天填） | |

### 本機測試時踩到的坑

- 伺服器要在**專案根目錄**啟動。在 `tools/offline_test/` 裡啟動的話，頁面抓不到 `../../assets/`，MediaPipe 和快取都會失敗（`mic_test.html` 的說明是在自己的資料夾啟動，兩者不同）
