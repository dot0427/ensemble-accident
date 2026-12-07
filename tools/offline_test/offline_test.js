// 離線開啟測試頁的主程式（ES 模組）。
// 這個檔案能執行，本身就代表「ES 模組載入成功」。
// 每個檢查各自 try/catch，一項失敗不會影響其他項。

import { FilesetResolver, HandLandmarker } from '../../assets/mediapipe/vision_bundle.mjs';

// MediaPipe 檔案的絕對網址。
// 用 import.meta.url（這個 js 檔自己的網址）來算，而不是用頁面網址，
// 因為 MediaPipe 內部會用 <script> 和 fetch 去抓這些檔案，相對路徑容易算錯。
const WASM_DIR = new URL('../../assets/mediapipe/wasm', import.meta.url).href;
const MODEL_URL = new URL('../../assets/mediapipe/hand_landmarker.task', import.meta.url).href;

const $ = id => document.getElementById(id);

// ---------- 畫面工具 ----------

const logEl = $('log');
function log(...parts) {
  const time = new Date().toLocaleTimeString('zh-TW', { hour12: false });
  logEl.textContent += `[${time}] ${parts.join(' ')}\n`;
  logEl.scrollTop = logEl.scrollHeight;
}

/**
 * 更新檢查表的一列。
 * @param {string} id   檢查項目的 DOM id，例如 'chk-online'
 * @param {boolean|null} ok  true＝✅，false＝❌，null＝⏳（進行中或未知）
 * @param {string} text 顯示在右邊的說明
 */
export function setItem(id, ok, text) {
  const li = $(id);
  li.querySelector('.icon').textContent = ok === true ? '✅' : ok === false ? '❌' : '⏳';
  li.querySelector('.text').textContent = text;
}

// ---------- 1. ES 模組 ----------

setItem('chk-module', true, '已載入');
log('瀏覽器：' + navigator.userAgent);
log('頁面網址：' + location.href);

// ---------- 2. 網路狀態 ----------

function updateOnline() {
  // navigator.onLine 只能代表「有沒有接上網路」，不保證真的連得到外面，但用來確認「現在是不是離線」夠用了
  if (navigator.onLine) setItem('chk-online', true, '連網中');
  else setItem('chk-online', false, '離線（測離線時這行是 ❌ 才正確）');
}
updateOnline();
window.addEventListener('online', () => { updateOnline(); log('網路狀態：連網'); });
window.addEventListener('offline', () => { updateOnline(); log('網路狀態：離線'); });

// ---------- 3. 離線快取、快取內容、長期保存（Task 3 才加入） ----------

setItem('chk-sw', null, '尚未加入');
setItem('chk-cache', null, '尚未加入');
setItem('chk-persist', null, '尚未加入');

// ---------- 4. MediaPipe ----------

let landmarker = null; // 建立成功後才會有值，攝影機迴圈會檢查它

async function createLandmarker(vision, delegate) {
  return HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'VIDEO',
    numHands: 2,
  });
}

async function initMediaPipe() {
  setItem('chk-mediapipe', null, '載入中…');
  const t0 = performance.now();
  try {
    const vision = await FilesetResolver.forVisionTasks(WASM_DIR);
    let delegate = 'GPU';
    try {
      landmarker = await createLandmarker(vision, 'GPU');
    } catch (gpuErr) {
      // GPU 不能用時（例如顯示卡驅動不支援）改用 CPU，這樣才不會把「GPU 問題」誤判成「離線載入失敗」
      log('GPU 模式失敗，改用 CPU：' + gpuErr.message);
      delegate = 'CPU';
      landmarker = await createLandmarker(vision, 'CPU');
    }
    const ms = Math.round(performance.now() - t0);
    setItem('chk-mediapipe', true, `Hand Landmarker 建立成功（${delegate}，${ms} ms）`);
    log(`MediaPipe 建立成功：${delegate}，${ms} ms`);
  } catch (e) {
    setItem('chk-mediapipe', false, '建立失敗：' + (e.message || e));
    log('MediaPipe 建立失敗：' + (e.stack || e));
  }
}
initMediaPipe();

// ---------- 5. 權限狀態 ----------

// 記錄兩種權限目前的狀態，合併成一行顯示
const permState = { microphone: '查詢中', camera: '查詢中' };
const PERM_TEXT = { granted: '已允許', prompt: '會詢問', denied: '已封鎖' };

function showPerm() {
  const both = permState.microphone === 'granted' && permState.camera === 'granted';
  const anyDenied = permState.microphone === 'denied' || permState.camera === 'denied';
  const text = `麥克風：${PERM_TEXT[permState.microphone] || permState.microphone}｜攝影機：${PERM_TEXT[permState.camera] || permState.camera}`;
  setItem('chk-perm', both ? true : anyDenied ? false : null, text);
}

async function watchPermission(name) {
  try {
    const status = await navigator.permissions.query({ name });
    permState[name] = status.state;
    // 使用者在網址列改權限時會觸發 change，畫面跟著更新
    status.addEventListener('change', () => {
      permState[name] = status.state;
      log(`權限變更：${name} → ${status.state}`);
      showPerm();
    });
  } catch (e) {
    permState[name] = '無法查詢';
    log(`查詢 ${name} 權限失敗：${e.message}`);
  }
  showPerm();
}
watchPermission('microphone');
watchPermission('camera');

// ---------- 6. 麥克風＋攝影機 ----------

const video = $('video');
let audioCtx = null;
let analyser = null;
const audioBuf = new Float32Array(1024);
let lastVideoTime = -1;

async function startMedia() {
  $('btnMedia').disabled = true;
  setItem('chk-media', null, '開啟中…');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });

    // 攝影機畫面
    video.srcObject = stream;
    await video.play();

    // 麥克風音量：stream → AnalyserNode，每個畫面算一次 RMS
    // AudioContext 必須在使用者點擊後建立，這裡是按鈕觸發的，所以可以
    audioCtx = new AudioContext();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    audioCtx.createMediaStreamSource(stream).connect(analyser);

    const v = stream.getVideoTracks()[0];
    const a = stream.getAudioTracks()[0];
    setItem('chk-media', true, `攝影機：${v.label}\n麥克風：${a.label}`);
    log(`已開啟 攝影機=${v.label} 麥克風=${a.label}`);
    requestAnimationFrame(mediaLoop);
  } catch (e) {
    // 常見：NotAllowedError（被拒絕或封鎖）、NotFoundError（沒有裝置）、NotReadableError（裝置被別的程式佔用）
    setItem('chk-media', false, `開啟失敗：${e.name}（${e.message}）`);
    log(`開啟麥克風＋攝影機失敗：${e.name} ${e.message}`);
    $('btnMedia').disabled = false;
  }
}

function mediaLoop() {
  // 手部偵測：同一個畫面不要重複偵測
  if (landmarker && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const result = landmarker.detectForVideo(video, performance.now());
    $('handCount').textContent = `${result.landmarks.length} 隻`;
  } else if (!landmarker) {
    $('handCount').textContent = 'MediaPipe 還沒好';
  }

  // 麥克風音量（dB），-70～0 dB 對應 0～100%，和 mic_test.html 一樣
  if (analyser) {
    analyser.getFloatTimeDomainData(audioBuf);
    let sum = 0;
    for (let k = 0; k < audioBuf.length; k++) sum += audioBuf[k] * audioBuf[k];
    const rms = Math.sqrt(sum / audioBuf.length);
    const db = rms > 0 ? 20 * Math.log10(rms) : -100;
    $('micDb').textContent = db.toFixed(0) + ' dB';
    $('micBar').style.width = Math.max(0, Math.min(100, ((db + 70) / 70) * 100)) + '%';
  }

  requestAnimationFrame(mediaLoop);
}

$('btnMedia').addEventListener('click', startMedia);
