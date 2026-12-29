# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# 合奏事故（Ensemble Accident）：程式說明

我是這個專案的程式，會 Python、C++、Java 和全端網頁，**沒用過 React**。請用繁體中文回答，程式註解也用繁體中文。我需要看得懂每一段程式，因為之後要自己維護和除錯。

## 專案是什麼

靈感來自電腦遊戲《長號冠軍》（Trombone Champ）的雙人網頁遊戲，會在現場電腦的瀏覽器上展示。兩位玩家各自用**吹氣**和**手勢**控制一個樂器，合奏同一首歌，結算時顯示各自的命中率和一句吐槽。

## 目前進度與執行方式

- **遊戲本體**：完成「第 1 步：鍵盤版核心」（判定、命中率、結算）、「手勢控制音高」（MediaPipe）、「麥克風吹氣」（兩支 USB 麥克風；手勢或麥克風失敗都會自動退回鍵盤）、「畫面骨架」（16:9 舞台、左右兩個靜態人物、灰色連續曲線題目、沿著曲線判定）、「聲音」（直笛、薩克斯風現場合成、破音、limiter、伴奏同步）、「判定回饋」（每個音 PERFECT／GOOD／BAD／MISS、Combo、上方兩角的表情、結算統計）、「色塊生長」（吹對的地方沿著曲線長出硬邊低多邊形色塊，粗細跟吹氣強度，1P 冷色、2P 暖色，到中央消失）和「雙人融合」（兩人同一刻都吹對的色塊走到中央時變胖、中間換成合作色，中線上長出連接面；結算畫面上方畫整首歌的合奏作品）。設計見 `docs/superpowers/specs/2026-12-10-core-gameplay-design.md`、`docs/superpowers/specs/2026-12-18-gesture-pitch-design.md`、`docs/superpowers/specs/2026-12-23-mic-breath-design.md`、`docs/superpowers/specs/2026-12-27-visual-skeleton-design.md`、`docs/superpowers/specs/2026-12-27-sound-design.md`、`docs/superpowers/specs/2026-12-28-feedback-design.md`、`docs/superpowers/specs/2026-12-29-growth-design.md`、`docs/superpowers/specs/2026-12-29-fusion-design.md`
  - **畫面方向**：畫面照美術的《BEND THE NOTE 開發規格書》，音高控制（手勢）和聲音照本文件。規格書裡的搖桿、D／← 按鍵、「不要 Web Audio」都不採用；規格書提到的「現有專案／Demo」不存在；遊戲名稱還沒定案，先不改名
  - 入口 `index.html`：在專案根目錄執行 `python3 -m http.server 8000`，開 `http://localhost:8000/`
  - 程式在 `src/`（`game/` 判定與流程、`input/` 輸入來源、`ui/` 畫面、`audio/` 共用的 AudioContext、樂器合成、伴奏），可調數值都在 `src/game/config.js`（題目曲線的休止門檻是 `chartRestGap`；版面是 `barX`、`leadIn`（＝伴奏的一小節）、`trackLineWidth`、`character…`、`characters`；手勢是 `gesture…` 開頭的值；麥克風的門檻差距、吹氣換算等是 `mic…` 開頭的值；聲音是 `sound…`、`accompaniment…`、`keyboardBreath`；判定分級是 `grade…`，角落動畫和版面是 `feedback…`、`corner…`，表情是 `face…`；色塊是 `block…`；融合是 `fusion…`，結算的合奏作品是 `art…`）。兩種樂器的音色在 `src/audio/instruments.js`
  - 開始畫面可以選音高用手勢或鍵盤；手勢模式下畫面下方有攝影機預覽，顯示分界線、作用範圍和偵測速度（GPU／CPU、每秒幾次、偵測 ms、延遲 ms）
  - 開始畫面也可以選吹氣用麥克風或鍵盤。「設定麥克風」打開設定畫面（量底噪 → 對著 1P 吹 → 對著 2P 吹 → 試吹），現場開場做一次，設定存在瀏覽器的 localStorage（`ensemble.mics`），重新整理後直接沿用
  - **現場檢查喇叭漏音**：麥克風設定的試吹步驟按「播放測試聲」（伴奏的和弦＋兩個樂器的最低音，後半段破音，播 4 秒），用遊戲時的喇叭音量。播放時音量條不可以碰到門檻線，碰到就把喇叭轉小聲、拿遠或轉向，或讓麥克風更靠近嘴巴，再測一次
  - 麥克風設定跟網址綁在一起：`localhost` 和 GitHub Pages 要各設定一次，現場用哪個網址開就在那個網址設定
  - 自動測試：專案根目錄執行 `node --test tests/`（Node.js 內建，不用安裝套件）。**要加 `tests/`**，不加的話 Node 會把 `tools/offline_test/offline_test.js` 也當成測試檔
  - 後續步驟：照美術規格書，剩下軟糖人物（網格變形）和間奏律動，使用者 2026-12-27 決定先不做；之後的方向再跟使用者確認
- 另外有兩個獨立原型：
  - `tools/mic_test.html`：雙麥克風＋低頻吹氣偵測
  - `tools/offline_test/`：離線開啟測試頁（service worker 快取＋MediaPipe＋權限檢查），線上版 <https://dot0427.github.io/ensemble-accident/tools/offline_test/>
- `assets/characters/`：人物圖（美術的角色設定圖，使用者去背；來源和用途見裡面的 README）。樂器出口的位置和表情圖每一格的範圍（`faces`）記在 `config.js` 的 `characters`，換圖要重新量
- `assets/audio/twinkle-accompaniment.mp3`：伴奏（72 BPM，第 1 小節是 4 下預備拍，只有鋼琴和弦）。來源是 `tools/accompaniment/make_midi.py` 產生的 MIDI，拖進 GarageBand 匯出 MP3。改速度或和弦時：改 `make_midi.py` 重跑 → 拖進 GarageBand（**記得把專案速度改成跟 MIDI 一樣**，不然會用 120 BPM 匯出）→ 匯出 MP3 覆蓋這個檔案 → 確認 `config.js` 的 `leadIn` 還是一小節
- `assets/mediapipe/`：MediaPipe `@mediapipe/tasks-vision` 1.3.0 和手部模型檔（來源與更新方法見裡面的 README）
- 用到 `assets/` 的頁面（例如 `offline_test`）一定要在**專案根目錄**啟動伺服器，在頁面自己的資料夾啟動會抓不到 `../../assets/`
- 沒有建置、lint 或測試指令（沒有打包工具，也沒有 package.json），驗證方式是開瀏覽器手動測
- 本機開啟：在專案根目錄執行 `python3 -m http.server`，再用 Chrome 開 `http://localhost:8000/tools/mic_test.html`（不要用 file://，原因見「環境限制」）
- `mic_test.html` 裡已經處理好、之後寫輸入層時要沿用的細節：
  - Windows Chrome 的裝置清單會多出 `deviceId` 為 `default` 和 `communications` 的捷徑，要濾掉，否則同一支麥克風會被選兩次
  - 開兩個裝置後比對 `track.getSettings().deviceId`，相同就代表系統把兩支當成同一支
  - 吹氣判定：`MediaStreamSource → BiquadFilter(lowpass 250 Hz) → AnalyserNode`，算 RMS 轉 dB 再跟門檻比；畫面上用 -70～0 dB 對應 0～100%（遊戲裡正式的 `breath` 換算見 `docs/superpowers/specs/2026-12-23-mic-breath-design.md`）

## 核心規則（不要改動）

每位玩家的音符條要**同時**符合兩件事才會亮：

1. 玩家正在吹氣（氣流超過門檻）
2. 音符碰到偵測條

少一個就維持灰色，所以一條音符可以一半亮、一半灰。命中率 ＝ 亮的長度 ÷ 音符長度。

### 判定狀態

| 狀態 | 條件 | 聲音 |
|---|---|---|
| 待機 | 沒有音符碰到偵測條，也沒吹氣 | 靜音 |
| 命中 | 有吹氣，且音符碰到偵測條 | 音符變亮，發出當下音高 |
| 吹錯時機 | 有吹氣，但音符沒碰到偵測條 | 破音 |
| 漏吹 | 音符碰到偵測條，但沒吹氣 | 靜音，音符維持灰色 |
| 結算 | 歌曲結束 | 顯示命中率與一句吐槽 |

## 輸入

輸入層對遊戲只輸出每位玩家一組值：`{ breath: 0–100, pitch: 0–1, active: boolean }`，約每 50 ms 更新一次。遊戲邏輯**不可以**直接依賴任何特定輸入來源，輸入來源要能在執行中切換。

### 吹氣：兩支 USB 麥克風（每位玩家一支）

- 用 `getUserMedia` 指定 `deviceId`，關閉 `echoCancellation`、`noiseSuppression`、`autoGainControl`
- 只看**低頻能量**（低通約 250 Hz，吹氣的風聲特徵），不看整體音量，避免喇叭的聲音被誤判成吹氣
- 開場量一次環境底噪做校準，門檻預設約 -40 dB（要實測調整）
- 1P、2P 用「請對著 1P 的麥克風吹氣」的步驟指派，不要靠裝置名稱，因為兩支麥克風可能同名
- 參考原型：`tools/mic_test.html`（Mac Chrome 上已驗證能同時開兩個裝置；Windows 尚未驗證）

### 音高：MediaPipe 手勢（一台網路攝影機）

- MediaPipe Hand Landmarker（網頁版），畫面**分左右兩區**，左區是 1P，右區是 2P，不要用左右手標籤判斷玩家
- 拇指和食指捏起來 ＝ 開始偵測，手的位置決定音高；放開手指 ＝ 停止偵測，音高小點停住；手離開鏡頭 ＝ 靜音並提示「找不到手」
- 要做平滑處理（避免抖動）
- 「手越高音越高」是暫定方向，尚未確認
- 延遲目標約 0.1 秒，**只是目標，尚未實測**

### 備案

1. 理想：麥克風吹氣＋手勢音高
2. 音高備案：音高改鍵盤（1P：W／S，2P：↑／↓），吹氣仍用麥克風
3. 保底：吹氣改按鍵（1P：空白鍵，2P：Enter），音高用鍵盤

## 聲音

- 全部用 Web Audio 現場合成，不用樂器錄音（音高是連續的，錄音檔無法平順變音）
- 基本音源鏈：oscillator → BiquadFilter → GainNode；頻率來自音高值，音量和濾波開合來自吹氣值
- 直笛高八度發聲（畫面和判定不變）；音高偏掉就是走音（照玩家的音高發聲），只有休止中連續吹超過 0.2 秒（`soundWrongGrace`）才破音（使用者 2026-12-27 決定）
- 雙人疊加用 limiter 控制音量（`DynamicsCompressorNode`，高壓縮比、低門檻）
- 破音用 distortion（`WaveShaperNode`），對應「吹錯時機」
- 伴奏用事先做好的音檔，以 AudioContext 的時鐘當同步基準
- 瀏覽器要使用者點一下才能發聲，開始畫面的按鈕負責 `AudioContext.resume()`
- 歌曲用公版曲

### 兩種樂器（每種樂器是一組可替換的參數，不要寫死）

| 樂器 | 起點配方（只是起點，要邊聽邊調） |
|---|---|
| 直笛 | 接近正弦波或三角波，加一點點氣音雜訊；泛音很少；吹太用力時加 distortion，做出尖叫聲 |
| 薩克斯風 | 鋸齒波加低通濾波，再加中頻共振濾波（鼻音感）、慢速顫音、起音時的氣音；合成只能做到「有那個感覺」，聽起來不夠像就先調參數，不要大改架構 |

## 環境限制

- 只支援 **Chrome／Edge**，不要為 Safari 做額外處理
- 現場是 Windows 電腦，網路狀況未知，所以**不可以依賴 CDN 或網路載入**（MediaPipe 的程式檔和模型檔都要放在專案裡）
- `getUserMedia` 需要 localhost 或 https。用 file:// 直接開啟時，每次都會跳權限視窗，而且會擋掉載入模型檔和 ES 模組
- **離線開啟方式：暫定方案 A（GitHub Pages ＋ service worker 離線快取）**。Mac 已驗證，現場 Windows 待報告前一天確認；備案 B 是單一 HTML 檔。設計與實測結果見 `docs/superpowers/specs/2026-12-07-offline-open-design.md`
  - 正式遊戲也要有自己的 service worker：快取清單要列出所有檔案；改了任何檔案都要把 `CACHE_VERSION` 加一，否則瀏覽器會一直用舊檔案
  - 存進快取時要用 `cache: 'reload'`，否則可能從 HTTP 快取存到舊檔案（GitHub Pages 會送 `Cache-Control: max-age=600`）

## 技術約定

- 純 HTML、JavaScript（ES modules）、Canvas，**不使用框架**；在離線打開方式決定之前，不要加打包工具
- 沒有我同意，不要新增套件或外部依賴
- 目錄建議：`src/input/`（輸入層）、`src/game/`（判定、計分、譜面）、`src/audio/`（合成、伴奏）、`src/ui/`（畫面）、`tools/`（獨立測試頁）、`assets/`
- 玩家一開始就寫成物件（各自有吹氣值、音高值、分數），雙人只是多開一個，不是重寫

## 工作方式

- 一次只做一個小功能，做完告訴我怎麼在瀏覽器驗證，我確認可以再往下
- 改動大的結構之前先問我
- 不確定的事（尤其是瀏覽器行為、MediaPipe 在 Windows 上的表現）請明講「我沒驗證過」，不要假設
- 每個階段都保持有一個**可以跑的版本**，不要讓專案長時間處於壞掉的狀態
