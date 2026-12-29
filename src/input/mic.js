// 麥克風的「瀏覽器部分」：列出麥克風、開麥克風、接上分析節點，以及每位玩家的吹氣輸入 MicInput。
//
// 每支麥克風：MediaStreamSource → 低通濾波（只留 250 Hz 以下的風聲）→ AnalyserNode，
// 遊戲每一幀呼叫 MicInput.read() 時，從 AnalyserNode 讀一段波形算音量，再換成 breath 0–100。
// 麥克風不接到喇叭（destination），避免回授。
//
// 麥克風（mediaDevices）和建立分析節點的函式（createChannel）都從 deps 傳進來：
// 瀏覽器裡用預設值；測試時換成假的物件（tests/micFakes.js），就能在 Node 測開啟、失敗、拔掉這些流程。

import { CONFIG } from '../game/config.js';
import { getAudioContext } from '../audio/context.js';
import { rmsDb, breathFromDb, filterRealMics } from './breath.js';

/** 開麥克風的參數：指定裝置，並關掉瀏覽器的回音消除、降噪、自動增益（它們會把吹氣的風聲當雜訊壓掉） */
export function micConstraints(deviceId) {
  return {
    audio: {
      deviceId: { exact: deviceId },
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
    video: false,
  };
}

/** 兩支麥克風的實際 deviceId 相同時的訊息 */
export const SAME_DEVICE_MESSAGE = '系統把兩支麥克風當成同一支';

/** 把瀏覽器的錯誤換成給人看的中文訊息 */
export function micErrorMessage(error) {
  switch (error.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return '麥克風權限被拒絕';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return '找不到設定的麥克風，請按「設定麥克風」重新設定';
    case 'NotReadableError':
    case 'AbortError':
      return '麥克風被其他程式佔用';
    default:
      return error.message || String(error);
  }
}

/**
 * 瀏覽器裡的分析節點（channel）：回傳 { readDb(), close() }
 * readDb() ＝ 這一刻低頻的音量（dB）。AudioContext 還沒開始跑時（使用者還沒點過任何東西）
 * 直接回傳 -100：不確定那時 AnalyserNode 會給 0 還是舊資料，舊資料可能讓音符亂亮，所以不賭。
 */
function createChannel(stream, config = CONFIG) {
  const ctx = getAudioContext();
  const source = ctx.createMediaStreamSource(stream);
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = config.micLowpassHz;
  lowpass.Q.value = 0.7;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(lowpass);
  lowpass.connect(analyser);
  const buffer = new Float32Array(analyser.fftSize);
  return {
    readDb() {
      if (ctx.state !== 'running') return -100;
      analyser.getFloatTimeDomainData(buffer);
      return rmsDb(buffer);
    },
    close() {
      source.disconnect();
      lowpass.disconnect();
    },
  };
}

/** 瀏覽器裡用的預設 deps（只有在沒傳 deps 時才會執行，所以 Node 測試不會碰到 navigator） */
export function browserMicDeps() {
  return { mediaDevices: navigator.mediaDevices, createChannel };
}

function stopTracks(stream) {
  stream.getTracks().forEach(track => track.stop());
}

/** 關掉一支已開的麥克風：斷開分析節點、停掉串流 */
export function closeMic(mic) {
  mic.channel.close();
  stopTracks(mic.stream);
}

/**
 * 列出所有麥克風：[{ deviceId, label }]（濾掉 Windows 的「預設」「通訊」捷徑）
 * 名稱要拿到麥克風權限之後才看得到，所以先開一次麥克風取得權限、馬上關掉，再列清單。
 */
export async function listMics(mediaDevices) {
  const stream = await mediaDevices.getUserMedia({ audio: true });
  stopTracks(stream);
  return filterRealMics(await mediaDevices.enumerateDevices());
}

/**
 * 依序打開每一支麥克風，接上分析節點。
 * @param deps    { mediaDevices, createChannel }
 * @param devices [{ deviceId, label }]
 * @returns [{ deviceId, label, actualId, stream, channel }]
 *
 * actualId ＝ 瀏覽器回報的實際裝置代碼。兩個 deviceId 的實際代碼相同，代表系統把它們當成同一支，
 * 重複的只留第一個、其餘的馬上關掉（呼叫的人看回傳的數量就知道少了）。
 * 任一支打不開時，把已開的全部關掉，再丟出原本的錯誤。
 */
export async function openMics({ mediaDevices, createChannel }, devices) {
  const mics = [];
  try {
    for (const { deviceId, label } of devices) {
      const stream = await mediaDevices.getUserMedia(micConstraints(deviceId));
      addMic(mics, { deviceId, label, stream }, createChannel);
    }
    return mics;
  } catch (error) {
    mics.forEach(closeMic);
    throw error;
  }
}

/**
 * 跟 openMics 一樣，但打不開的麥克風跳過、不中斷（設定流程用：現場電腦可能還有筆電內建、
 * 攝影機的麥克風或虛擬裝置，其中一支被別的程式佔用，不應該害整個設定失敗）。
 * @returns { mics, firstError }：firstError 是第一支打不開的錯誤（全部都打開就是 null），
 *          打開的不夠用時，呼叫的人用它告訴工作人員原因
 */
export async function openAvailableMics({ mediaDevices, createChannel }, devices) {
  const mics = [];
  let firstError = null;
  for (const { deviceId, label } of devices) {
    let stream;
    try {
      stream = await mediaDevices.getUserMedia(micConstraints(deviceId));
    } catch (error) {
      firstError ??= error;
      continue;
    }
    addMic(mics, { deviceId, label, stream }, createChannel);
  }
  return { mics, firstError };
}

/** 把開好的串流加進 mics；實際裝置代碼和已經有的重複（系統當成同一支）就馬上關掉、不加 */
function addMic(mics, { deviceId, label, stream }, createChannel) {
  const track = stream.getAudioTracks()[0];
  const actualId = track.getSettings?.().deviceId ?? deviceId;
  if (mics.some(m => m.actualId === actualId)) {
    stopTracks(stream);
    return;
  }
  mics.push({ deviceId, label, actualId, stream, channel: createChannel(stream) });
}

/**
 * 一位玩家的吹氣輸入。MicManager 開好麥克風後用 attach() 接上分析節點和門檻。
 * read() 只提供 breath；pitch 和 active 由音高來源提供（見 combine.js），這裡填固定值。
 */
export class MicInput {
  constructor({ config = CONFIG } = {}) {
    this.config = config;
    this.channel = null;
    this.thresholdDb = 0;
  }

  attach(channel, thresholdDb) {
    this.channel = channel;
    this.thresholdDb = thresholdDb;
  }

  detach() {
    this.channel = null;
  }

  /** 輸入層的標準介面；麥克風還沒開好時 breath 是 0 */
  read() {
    const breath = this.channel ? breathFromDb(this.channel.readDb(), this.thresholdDb, this.config) : 0;
    return { breath, pitch: 0.5, active: true };
  }
}

/**
 * 用存檔的設定打開兩位玩家的麥克風，並在失敗時通知（main.js 用來退回鍵盤）。
 * 「失敗」：權限被拒、存的麥克風打不開、兩支其實是同一支、遊戲中某一支被拔掉（track 的 ended）。
 */
export class MicManager {
  /**
   * @param inputs   [MicInput, MicInput]：1P、2P 的吹氣輸入
   * @param config   設定（CONFIG）
   * @param onError  進入 error 狀態時呼叫一次，參數是中文錯誤訊息
   * @param onChange status 的 state 改變時呼叫（main.js 用來更新開始畫面的狀態文字）
   * @param deps     { mediaDevices, createChannel }，瀏覽器裡不用傳
   */
  constructor({ inputs, config = CONFIG, onError = () => {}, onChange = () => {}, deps = browserMicDeps() }) {
    this.inputs = inputs;
    this.config = config;
    this.onError = onError;
    this.onChange = onChange;
    this.deps = deps;
    this.mics = [];
    this.runId = 0; // 啟動編號，見 start() 的說明
    this.status = {
      state: 'idle', // idle 沒開／loading 開啟中／ready 可以用／error 失敗
      error: null,
      labels: null,  // [1P 的麥克風名稱, 2P 的麥克風名稱]
    };
  }

  /**
   * 用設定打開兩支麥克風（已經開著的先關掉）。
   * @param setup { players: [{ deviceId, label, thresholdDb }, { … }] }（breath.js 的存檔格式）
   *
   * 「啟動編號」跟 HandTracker 一樣：開麥克風要等，等的期間可能又按了一次或切回鍵盤。
   * 每次 start／stop 都把編號加一，等待結束時如果編號已經不是自己的，就把剛開的麥克風關掉、直接結束。
   */
  async start(setup) {
    const run = ++this.runId;
    this.closeAll();
    this.setState('loading');
    try {
      const mics = await openMics(this.deps, setup.players.map(p => ({ deviceId: p.deviceId, label: p.label })));
      if (run !== this.runId) {
        mics.forEach(closeMic);
        return;
      }
      this.mics = mics;
      if (mics.length < 2) {
        this.fail(SAME_DEVICE_MESSAGE);
        return;
      }
      // 麥克風被拔掉或被系統關掉時會觸發 ended
      mics.forEach(mic => mic.stream.getAudioTracks()[0].addEventListener('ended', () => {
        if (run === this.runId) this.fail('麥克風中斷');
      }));
      mics.forEach((mic, i) => this.inputs[i].attach(mic.channel, setup.players[i].thresholdDb));
      this.status.labels = setup.players.map(p => p.label);
      this.setState('ready');
    } catch (error) {
      if (run !== this.runId) return;
      this.fail(micErrorMessage(error));
    }
  }

  /** 關掉麥克風（開啟中呼叫也有效：等待結束後不會留下開著的麥克風） */
  stop() {
    this.runId++;
    this.closeAll();
    this.setState('idle');
  }

  // ---------- 以下是內部用的方法 ----------

  closeAll() {
    this.mics.forEach(closeMic);
    this.mics = [];
    this.inputs.forEach(input => input.detach());
    this.status.labels = null;
  }

  /** 失敗：關掉所有麥克風、通知一次。編號加一，之後其他麥克風再觸發 ended 也不會再通知 */
  fail(message) {
    this.runId++;
    this.closeAll();
    this.setState('error', message);
    this.onError(message);
  }

  setState(state, error = null) {
    this.status.state = state;
    this.status.error = error;
    this.onChange();
  }
}
