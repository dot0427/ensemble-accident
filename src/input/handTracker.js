// 手勢偵測的「瀏覽器部分」：開攝影機、載入 MediaPipe、每張新的攝影機畫面偵測一次手，
// 把結果交給兩位玩家各自的 GestureInput（gesture.js）。
//
// 偵測迴圈和遊戲的繪圖迴圈是分開的（使用者選的做法 A：同一個執行緒、偵測自己跑一個迴圈）：
// 用 video.requestVideoFrameCallback，攝影機每送來一張新畫面才偵測一次；遊戲每幀 read() 時拿最新的結果。
//
// 攝影機（mediaDevices）、<video>、MediaPipe 都從 deps 傳進來：
// 瀏覽器裡用預設值；測試時換成假的物件（tests/handTracker.test.js），就能在 Node 測啟動、斷線這些流程。

import { CONFIG } from '../game/config.js';
import { handPoint, pinchRatio, assignHands } from './gesture.js';

/** 瀏覽器裡用的預設 deps（只有在沒傳 deps 時才會執行，所以 Node 測試不會碰到 navigator／document） */
function browserDeps() {
  const video = document.createElement('video');
  video.muted = true;        // 沒有聲音，也避免瀏覽器擋自動播放
  video.playsInline = true;
  return {
    mediaDevices: navigator.mediaDevices,
    video,
    now: () => performance.now(),
    createLandmarker: loadMediaPipe,
  };
}

/**
 * 載入專案內的 MediaPipe（不可以用 CDN），做法和 tools/offline_test/offline_test.js 相同：
 * 先試 GPU，失敗（例如顯示卡驅動不支援）再改 CPU。
 * @returns { landmarker, delegate: 'GPU' | 'CPU' }
 */
async function loadMediaPipe(numHands) {
  const wasmDir = new URL('../../assets/mediapipe/wasm', import.meta.url).href;
  const modelUrl = new URL('../../assets/mediapipe/hand_landmarker.task', import.meta.url).href;
  const { FilesetResolver, HandLandmarker } = await import('../../assets/mediapipe/vision_bundle.mjs');
  const vision = await FilesetResolver.forVisionTasks(wasmDir);
  const create = delegate => HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: modelUrl, delegate },
    runningMode: 'VIDEO',
    numHands,
  });
  try {
    return { landmarker: await create('GPU'), delegate: 'GPU' };
  } catch (gpuError) {
    console.warn('MediaPipe GPU 模式失敗，改用 CPU：', gpuError);
    return { landmarker: await create('CPU'), delegate: 'CPU' };
  }
}

/** 把瀏覽器的錯誤換成給人看的中文訊息 */
function errorMessage(error) {
  switch (error.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return '攝影機權限被拒絕';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return '找不到攝影機';
    case 'NotReadableError':
    case 'AbortError':
      return '攝影機被其他程式佔用';
    default:
      return error.message || String(error);
  }
}

function stopTracks(stream) {
  stream.getTracks().forEach(track => track.stop());
}

export class HandTracker {
  /**
   * @param inputs   [GestureInput, GestureInput]：1P、2P 的手勢輸入
   * @param config   設定（CONFIG）
   * @param onError  進入 error 狀態時呼叫一次，參數是中文錯誤訊息（main.js 用來退回鍵盤）
   * @param onChange status 的 state 改變時呼叫（main.js 用來更新開始畫面的狀態文字）
   * @param deps     { mediaDevices, video, now, createLandmarker }，瀏覽器裡不用傳
   */
  constructor({ inputs, config = CONFIG, onError = () => {}, onChange = () => {}, deps = browserDeps() }) {
    this.inputs = inputs;
    this.config = config;
    this.onError = onError;
    this.onChange = onChange;
    this.deps = deps;
    this.video = deps.video;     // 預覽會畫這個 <video>
    this.hands = [];             // 最近一次偵測到的所有手：[{ x, y, ratio, owner: 0 | 1 | null }]
    this.status = {
      state: 'idle',             // idle 沒開／loading 載入中／ready 偵測中／error 失敗
      error: null,               // 錯誤訊息（ready 時也可能有：偵測出錯但迴圈還在跑）
      delegate: null,            // MediaPipe 用 GPU 還是 CPU
      detectsPerSecond: 0,       // 最近 1 秒偵測了幾次
      detectMs: 0,               // 上一次偵測花幾毫秒
      latencyMs: null,           // 攝影機拍到 → 偵測完成，花幾毫秒（瀏覽器有提供 captureTime 才有）
      deviceId: null,            // 目前開的攝影機
    };
    this.runId = 0;              // 啟動編號，見 start() 的說明
    this.stream = null;
    this.frameRequest = null;
    this.landmarkerPromise = null;
    this.detectTimes = [];       // 最近 1 秒內每次偵測完成的時間，用來算每秒幾次
    this.detectErrorLogged = false;
    this.errorSince = null;      // 偵測從什麼時候開始連續出錯（毫秒）；null ＝ 目前沒有出錯
  }

  /** 列出所有攝影機：[{ deviceId, label }]（拿到攝影機權限之前 label 可能是空字串） */
  static async listCameras(mediaDevices = navigator.mediaDevices) {
    const devices = await mediaDevices.enumerateDevices();
    return devices
      .filter(d => d.kind === 'videoinput')
      .map(d => ({ deviceId: d.deviceId, label: d.label }));
  }

  /**
   * 開攝影機並開始偵測（第一次呼叫時也會載入 MediaPipe）。已經在跑就先關掉舊的。
   * @param deviceId 指定攝影機；不給就用系統預設
   *
   * 為什麼要「啟動編號」：開攝影機、載入模型都要等，等的期間使用者可能又按了一次、切回鍵盤或換攝影機。
   * 每次 start／stop 都把編號加一，等待結束時如果編號已經不是自己的，就把剛拿到的攝影機關掉、直接結束，
   * 這樣任何時候最多只會有一個串流和一個偵測迴圈，攝影機燈也不會關不掉。
   */
  async start(deviceId) {
    const run = ++this.runId;
    this.stopStream();
    this.setState('loading', null);
    try {
      await this.loadLandmarker();
      if (run !== this.runId) return;

      const stream = await this.openCamera(deviceId);
      if (run !== this.runId) {
        stopTracks(stream);
        return;
      }
      this.stream = stream;
      const track = stream.getVideoTracks()[0];
      // 攝影機被拔掉或被系統關掉時會觸發 ended
      track.addEventListener('ended', () => {
        if (run === this.runId) this.fail('攝影機中斷');
      });
      this.status.deviceId = track.getSettings?.().deviceId ?? deviceId ?? null;

      this.video.srcObject = stream;
      await this.video.play();
      if (run !== this.runId) return;

      this.detectErrorLogged = false;
      this.errorSince = null;
      this.setState('ready', null);
      this.scheduleFrame(run);
    } catch (error) {
      if (run !== this.runId) return;
      this.fail(errorMessage(error));
    }
  }

  /** 換攝影機：關掉舊的、用新的重開；MediaPipe 模型已經載入過，不會重載 */
  async switchCamera(deviceId) {
    await this.start(deviceId);
  }

  /** 關攝影機、停止偵測（載入中呼叫也有效：等待結束後不會再開） */
  stop() {
    this.runId++;
    this.stopStream();
    this.setState('idle', null);
  }

  // ---------- 以下是內部用的方法 ----------

  /** 只載入一次 MediaPipe；同時有兩次 start 也只會載入一份。失敗時清掉，下次可以重試 */
  async loadLandmarker() {
    if (!this.landmarkerPromise) {
      this.landmarkerPromise = this.deps.createLandmarker(this.config.gestureNumHands);
    }
    try {
      const { landmarker, delegate } = await this.landmarkerPromise;
      this.landmarker = landmarker;
      this.status.delegate = delegate;
    } catch (error) {
      this.landmarkerPromise = null;
      throw new Error('手勢模型載入失敗：' + (error.message || error));
    }
  }

  /**
   * 開攝影機。指定的攝影機打不開時（不存在、被其他程式佔用、壞掉），改開系統預設的攝影機再試一次：
   * 不然記住的那支一直打不開，每次選手勢都會失敗，又因為選單只在手勢準備好時才出現，就沒辦法換別支。
   * 只有「權限被拒」不重試：權限是整個網站的，換一支也一樣會被拒。
   */
  async openCamera(deviceId) {
    const constraints = id => ({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, deviceId: id ? { exact: id } : undefined },
      audio: false, // 麥克風之後用 deviceId 另外開
    });
    try {
      return await this.deps.mediaDevices.getUserMedia(constraints(deviceId));
    } catch (error) {
      const permissionDenied = error.name === 'NotAllowedError' || error.name === 'SecurityError';
      if (deviceId && !permissionDenied) {
        return await this.deps.mediaDevices.getUserMedia(constraints(undefined));
      }
      throw error;
    }
  }

  /** 進入 error 狀態：關掉攝影機、通知 main.js（只通知一次） */
  fail(message) {
    this.runId++; // 讓這次啟動的其他事件（例如第二次 ended）都被忽略
    this.stopStream();
    this.setState('error', message);
    this.onError(message);
  }

  stopStream() {
    if (this.frameRequest !== null) {
      this.video.cancelVideoFrameCallback(this.frameRequest);
      this.frameRequest = null;
    }
    if (this.stream) {
      stopTracks(this.stream);
      this.stream = null;
    }
    this.video.srcObject = null;
    this.hands = [];
  }

  setState(state, error) {
    this.status.state = state;
    this.status.error = error;
    this.onChange();
  }

  /** 等攝影機的下一張新畫面 */
  scheduleFrame(run) {
    this.frameRequest = this.video.requestVideoFrameCallback((timestamp, metadata) => {
      this.frameRequest = null;
      if (run !== this.runId) return;
      this.detect(metadata);
      if (run === this.runId) this.scheduleFrame(run); // detect() 可能判定失敗並關掉攝影機，這時不再排下一張
    });
  }

  /** 偵測一次：找出所有手 → 分給兩位玩家 → 更新統計數字 */
  detect(metadata) {
    const now = this.deps.now;
    const start = now();
    let result;
    try {
      result = this.landmarker.detectForVideo(this.video, start);
    } catch (error) {
      // 偵測出錯（例如 GPU 出問題）：只記錄一次，迴圈繼續跑，否則畫面會靜靜地卡住，看起來像當機。
      // 但如果一直出錯超過 gestureDetectErrorTimeout 秒，就當成失敗（main.js 會退回鍵盤），不然整局都是「找不到手」
      if (this.errorSince === null) this.errorSince = start;
      if (!this.detectErrorLogged) {
        console.error('手部偵測錯誤：', error);
        this.detectErrorLogged = true;
        this.status.error = '手部偵測錯誤：' + (error.message || error);
        this.onChange();
      }
      if (start - this.errorSince > this.config.gestureDetectErrorTimeout * 1000) this.fail('手部偵測一直出錯');
      return;
    }
    const end = now();
    // 偵測成功：之前偶爾出的錯已經恢復，清掉錯誤訊息（下次再出錯會重新記錄）
    this.errorSince = null;
    if (this.detectErrorLogged) {
      this.detectErrorLogged = false;
      this.status.error = null;
      this.onChange();
    }

    const aspect = this.video.videoWidth && this.video.videoHeight
      ? this.video.videoWidth / this.video.videoHeight
      : 4 / 3;
    const hands = (result.landmarks || []).map(lm => ({ ...handPoint(lm), ratio: pinchRatio(lm, aspect) }));
    const chosen = assignHands(hands, this.inputs.map(input => input.pinching), this.config);
    chosen.forEach((hand, player) => this.inputs[player].update(hand, end));
    this.hands = hands.map(hand => {
      const owner = chosen.indexOf(hand);
      return { ...hand, owner: owner === -1 ? null : owner };
    });

    // 統計數字（給預覽顯示）
    this.status.detectMs = end - start;
    this.detectTimes.push(end);
    this.detectTimes = this.detectTimes.filter(t => end - t <= 1000);
    this.status.detectsPerSecond = this.detectTimes.length;
    // captureTime：攝影機拍下這張畫面的時間（Chrome 對 webcam 是否提供，沒驗證過）
    this.status.latencyMs = typeof metadata?.captureTime === 'number' ? end - metadata.captureTime : null;
  }
}
