# MediaPipe 檔案（離線用）

現場不能依賴網路，所以 MediaPipe 的程式檔、wasm 和模型都放在這裡。

| 檔案 | 來源 |
|---|---|
| `vision_bundle.mjs`、`wasm/vision_wasm_internal.js`、`wasm/vision_wasm_internal.wasm`、`LICENSE` | npm 套件 `@mediapipe/tasks-vision` **1.3.0**：<https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-1.3.0.tgz> |
| `hand_landmarker.task` | Google 官方手部模型（float16）：<https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task>（下載日期 2026-12-07，7819105 bytes） |

授權：Apache License 2.0（見 `LICENSE`）。

## 為什麼只放這幾個檔

`FilesetResolver.forVisionTasks('路徑')` 預設只會載入 `vision_wasm_internal.js` 和 `vision_wasm_internal.wasm`（讀 1.3.0 原始碼確認過）。套件裡的 `vision_wasm_module_internal.*`、`.cjs`、`.map` 都用不到，所以沒放。

## 怎麼更新版本

1. 下載新版套件包：`curl -L -o tv.tgz https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-版本號.tgz`
2. 解開：`tar xzf tv.tgz`，會得到 `package/` 資料夾
3. 用 `package/` 裡的同名檔案覆蓋這裡的檔案，並更新上面表格的版本號
4. 如果有用 service worker 快取（例如 `tools/offline_test/sw.js`），記得改它的快取版本號
