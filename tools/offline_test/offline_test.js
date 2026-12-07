// 離線開啟測試頁的主程式（ES 模組）。
// 這個檔案能執行，本身就代表「ES 模組載入成功」。
// 每個檢查各自 try/catch，一項失敗不會影響其他項。
//
// 注意：MediaPipe 不在檔案開頭用 import 載入，而是在 initMediaPipe() 裡用 await import() 載入。
// 開頭的 import 只要有一個檔案載入失敗，整個檔案都不會執行，畫面會誤報成「ES 模組沒有載入」；
// 改成在函式裡載入，失敗時只有「MediaPipe」那一項會是 ❌。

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

// ---------- 3. 離線快取（service worker） ----------

// 頁面載入「當下」有沒有被 service worker 接管。
// 有的話，代表這次的頁面本身就是從快取拿的；沒有的話，代表這次是從網路載入（通常是第一次開啟）。
const servedByCache = Boolean(navigator.serviceWorker && navigator.serviceWorker.controller);
let installFailed = false;

function showSwState(registration) {
  if (installFailed) return; // 失敗訊息已經顯示，不要被蓋掉
  if (servedByCache) {
    setItem('chk-sw', true, '這次的頁面是從離線快取提供的');
  } else if (registration && registration.active) {
    setItem('chk-sw', null, '快取已準備好，但這次頁面是從網路載入的。\n請重新整理一次，這行變成 ✅ 才算成功。');
  } else {
    setItem('chk-sw', null, '第一次開啟，正在把檔案存進快取（約 23 MB）…\n完成後請重新整理一次。');
  }
}

async function initServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    // file:// 或 http 非 localhost 的網址都沒有 service worker
    setItem('chk-sw', false, '這個開啟方式不支援 service worker（需要 localhost 或 https）');
    return;
  }

  // service worker 安裝成功或失敗時會傳訊息過來（見 sw.js 的 tellPages）
  navigator.serviceWorker.addEventListener('message', event => {
    const msg = event.data || {};
    if (msg.type === 'install-ok') {
      log(`快取 ${msg.version} 下載完成`);
      showCache();
    } else if (msg.type === 'install-error') {
      installFailed = true;
      setItem('chk-sw', false, `快取 ${msg.version} 安裝失敗：${msg.message}\n（快取清單裡可能有檔案不存在）`);
      log(`快取 ${msg.version} 安裝失敗：${msg.message}`);
    }
  });

  // service worker 換人接管時（第一次安裝完成，或改了版本號）更新畫面
  navigator.serviceWorker.addEventListener('controllerchange', async () => {
    log('service worker 已接管這個頁面');
    if (servedByCache && !installFailed) {
      // 這個頁面本來就由舊版快取提供，現在新版接手了（通常是改了 CACHE_VERSION）。
      // 畫面上跑的還是舊檔案，要再重新整理一次才會用到新檔案。
      setItem('chk-sw', null, '新版快取已裝好，但畫面上還是舊版檔案。\n請再重新整理一次才會用到新檔案。');
    } else {
      showSwState(await navigator.serviceWorker.getRegistration());
    }
    showCache();
  });

  try {
    const registration = await navigator.serviceWorker.register('./sw.js');
    log('service worker 註冊成功，範圍：' + registration.scope);
    showSwState(registration);
  } catch (e) {
    setItem('chk-sw', false, 'service worker 註冊失敗：' + e.message);
    log('service worker 註冊失敗：' + e.message);
  }
}

// ---------- 4. 快取內容 ----------

const formatMB = bytes => (bytes / 1024 / 1024).toFixed(1) + ' MB';

async function showCache() {
  try {
    // 列出這個網站所有的快取。正常應該只有一個（目前版本），出現兩個代表舊版沒被刪掉
    const names = await caches.keys();
    if (names.length === 0) {
      setItem('chk-cache', null, '快取是空的');
      log('快取內容：空的');
      return;
    }
    const lines = [];
    let total = 0;
    for (const name of names) {
      const cache = await caches.open(name);
      const requests = await cache.keys();
      lines.push(`【${name}】${requests.length} 個檔案`);
      for (const req of requests) {
        const res = await cache.match(req);
        // 優先讀標頭裡的檔案大小，比較快（wasm 有 15 MB）。
        // 但 GitHub Pages 會把 JS／HTML 壓縮後傳送，這時 Content-Length 是「壓縮後」的大小，不是實際大小，
        // 所以有 Content-Encoding（代表有壓縮）或沒有 Content-Length 時，改成把檔案讀出來量。
        const header = res.headers.get('Content-Length');
        const compressed = res.headers.get('Content-Encoding');
        const size = header && !compressed ? Number(header) : (await res.blob()).size;
        total += size;
        lines.push(`  ${new URL(req.url).pathname}  ${formatMB(size)}`);
      }
    }
    lines.unshift(`總計 ${formatMB(total)}`);
    log(`快取內容：${names.length} 組，總計 ${formatMB(total)}`);
    setItem('chk-cache', names.length === 1 ? true : null, lines.join('\n'));
  } catch (e) {
    setItem('chk-cache', false, '讀取快取失敗：' + e.message);
  }
}

// ---------- 5. 長期保存 ----------

async function initPersist() {
  try {
    // persist()：請瀏覽器不要在空間不足時自動清掉這個網站的資料。
    // Chrome 會依網站的使用情況（例如有沒有加入書籤、常不常開）自己決定要不要核准，不會跳視窗詢問。
    const granted = await navigator.storage.persist();
    const { usage, quota } = await navigator.storage.estimate();
    const usageText = `已用 ${formatMB(usage)}／上限 ${formatMB(quota)}`;
    if (granted) setItem('chk-persist', true, `已核准｜${usageText}`);
    else setItem('chk-persist', null, `未核准（不影響離線使用，只是瀏覽器空間不足時比較可能清掉快取）｜${usageText}`);
    log('長期保存：' + (granted ? '已核准' : '未核准') + '，' + usageText);
  } catch (e) {
    setItem('chk-persist', false, '查詢失敗：' + e.message);
  }
}

initServiceWorker();
showCache();
initPersist();

// ---------- 6. MediaPipe ----------

let landmarker = null; // 建立成功後才會有值，攝影機迴圈會檢查它

async function createLandmarker(HandLandmarker, vision, delegate) {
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
    const { FilesetResolver, HandLandmarker } = await import('../../assets/mediapipe/vision_bundle.mjs');
    const vision = await FilesetResolver.forVisionTasks(WASM_DIR);
    let delegate = 'GPU';
    try {
      landmarker = await createLandmarker(HandLandmarker, vision, 'GPU');
    } catch (gpuErr) {
      // GPU 不能用時（例如顯示卡驅動不支援）改用 CPU，這樣才不會把「GPU 問題」誤判成「離線載入失敗」
      log('GPU 模式失敗，改用 CPU：' + gpuErr.message);
      delegate = 'CPU';
      landmarker = await createLandmarker(HandLandmarker, vision, 'CPU');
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

// ---------- 7. 權限狀態 ----------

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

// ---------- 8. 麥克風＋攝影機 ----------

const video = $('video');
let audioCtx = null;
let analyser = null;
const audioBuf = new Float32Array(1024);
let lastVideoTime = -1;
let detectErrorLogged = false; // 偵測錯誤只記一次，避免每個畫面都寫一行把紀錄區洗掉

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
    // 用 try/catch 包起來：偵測出錯（例如 GPU 出問題）時，只顯示錯誤，迴圈繼續跑，
    // 否則整個迴圈會停掉，手的數量和音量條都會靜靜地卡住，看起來像當機
    try {
      const result = landmarker.detectForVideo(video, performance.now());
      $('handCount').textContent = `${result.landmarks.length} 隻`;
    } catch (e) {
      $('handCount').textContent = '偵測出錯（見紀錄）';
      if (!detectErrorLogged) {
        log('手部偵測錯誤：' + (e.stack || e));
        detectErrorLogged = true;
      }
    }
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
