// 麥克風設定流程（工作人員開場做一次）：
//   opening   開啟中：取得權限、列出麥克風、全部打開（打不開的跳過，例如被別的程式佔用的）
//   calibrate ① 請保持安靜：量每支麥克風的底噪，算出各自的門檻
//   assign1   ② 請對著 1P 的麥克風吹氣：哪一支上升最多、連續超過門檻 0.3 秒，就是 1P
//   assign2   ③ 請對著 2P 的麥克風吹氣：從剩下的麥克風裡找
//   test      ④ 試吹看看：只顯示分配好的兩支，按「完成」就用 result() 存檔
//   error     出錯（權限被拒、少於兩支、兩支其實是同一支），只能重來或取消
//
// 這裡只有流程，沒有畫面：畫面（src/ui/micSetupScreen.js）每一幀呼叫 update()，再用 levels() 畫音量條。
// 麥克風從 deps 傳進來，所以可以在 Node 用假的麥克風測試（tests/micSetup.test.js）。

import { CONFIG } from '../game/config.js';
import { floorFromLevels, thresholdFromFloor, BlowDetector, isWeakBlow } from './breath.js';
import { listMics, openAvailableMics, closeMic, micErrorMessage, SAME_DEVICE_MESSAGE, browserMicDeps } from './mic.js';

export class MicSetupFlow {
  /**
   * @param config 設定（CONFIG）
   * @param deps   { mediaDevices, createChannel }，瀏覽器裡不用傳
   */
  constructor({ config = CONFIG, deps = browserMicDeps() } = {}) {
    this.config = config;
    this.deps = deps;
    this.step = 'idle';
    this.error = null;
    // 打開的麥克風：openAvailableMics 的結果，再加上 db（這一刻的音量）、samples（量底噪時的紀錄）、floorDb、thresholdDb
    this.mics = [];
    this.assigned = [null, null]; // [1P, 2P]：{ deviceId, peakDb, weak }
    this.detector = null;
    this.calibrateStart = null;
    this.runId = 0; // 啟動編號：跟 MicManager 一樣，等待中被取消或重來時，把晚到的麥克風關掉
  }

  /** 從頭開始（打開設定畫面、按「重來」都呼叫這個） */
  async begin() {
    this.close();
    const run = this.runId;
    this.step = 'opening';
    this.error = null;
    this.assigned = [null, null];
    try {
      const devices = await listMics(this.deps.mediaDevices);
      if (run !== this.runId) return;
      if (devices.length < 2) {
        this.setError(`只找到 ${devices.length} 支麥克風，請再插一支後按重來`);
        return;
      }
      const { mics, firstError } = await openAvailableMics(this.deps, devices);
      if (run !== this.runId) {
        mics.forEach(closeMic);
        return;
      }
      this.mics = mics.map(mic => ({ ...mic, db: -100, samples: [], floorDb: null, thresholdDb: null }));
      if (this.mics.length < 2) {
        // 不夠兩支：有打不開的就說打不開的原因（權限被拒、被佔用…），不然就是兩支被系統當成同一支
        this.setError(firstError ? micErrorMessage(firstError) : SAME_DEVICE_MESSAGE + '，請換一個 USB 插孔或換一支麥克風');
        return;
      }
      this.step = 'calibrate';
      this.calibrateStart = null;
    } catch (error) {
      if (run !== this.runId) return;
      this.setError(micErrorMessage(error));
    }
  }

  /** 每一幀呼叫：讀每支麥克風的音量，依目前的步驟往下走。tSec ＝ 現在的時間（秒） */
  update(tSec) {
    // 每支只讀一次，存起來給 levels() 用（畫面上看到的數字就是判斷用的數字）
    this.mics.forEach(mic => { mic.db = mic.channel.readDb(); });

    if (this.step === 'calibrate') {
      if (this.calibrateStart === null) this.calibrateStart = tSec;
      this.mics.forEach(mic => mic.samples.push(mic.db));
      // 減一點點：避免浮點誤差讓 2 秒算成 1.9999999
      if (tSec - this.calibrateStart >= this.config.micCalibrateSeconds - 1e-9) {
        this.mics.forEach(mic => {
          mic.floorDb = floorFromLevels(mic.samples);
          mic.thresholdDb = thresholdFromFloor(mic.floorDb, this.config);
        });
        this.step = 'assign1';
        this.detector = new BlowDetector({ candidates: this.mics, config: this.config });
      }
    } else if (this.step === 'assign1' || this.step === 'assign2') {
      const levels = Object.fromEntries(this.mics.map(mic => [mic.deviceId, mic.db]));
      const found = this.detector.update(levels, tSec);
      if (!found) return;
      const player = this.step === 'assign1' ? 0 : 1;
      const mic = this.mics.find(m => m.deviceId === found.deviceId);
      this.assigned[player] = {
        deviceId: found.deviceId,
        peakDb: found.peakDb,
        weak: isWeakBlow(found.peakDb, mic.thresholdDb, this.config),
      };
      if (player === 0) {
        // 第 ③ 步：1P 那支不再是候選
        this.step = 'assign2';
        this.detector = new BlowDetector({
          candidates: this.mics.filter(m => m.deviceId !== found.deviceId),
          config: this.config,
        });
      } else {
        this.step = 'test';
      }
    }
  }

  /**
   * 畫音量條用：[{ deviceId, label, db, thresholdDb, player }]
   * thresholdDb 量完底噪前是 null；player 是 0（1P）、1（2P）或 null（還沒分配）。
   * 第 ④ 步（test）只回傳分配好的兩支，1P 在前。
   */
  levels() {
    const list = this.mics.map(mic => {
      const player = this.assigned.findIndex(a => a?.deviceId === mic.deviceId);
      return {
        deviceId: mic.deviceId,
        label: mic.label,
        db: mic.db,
        thresholdDb: mic.thresholdDb,
        player: player === -1 ? null : player,
      };
    });
    if (this.step === 'test') return [0, 1].map(player => list.find(item => item.player === player));
    return list;
  }

  /** 設定結果（只在第 ④ 步有效），格式同 breath.js 的存檔 */
  result() {
    return {
      version: 1,
      players: this.assigned.map(({ deviceId }) => {
        const mic = this.mics.find(m => m.deviceId === deviceId);
        return { deviceId, label: mic.label, floorDb: mic.floorDb, thresholdDb: mic.thresholdDb };
      }),
    };
  }

  /** 關掉所有麥克風（關掉設定畫面、重來之前都會呼叫）；等待中呼叫也有效 */
  close() {
    this.runId++;
    this.mics.forEach(closeMic);
    this.mics = [];
    this.detector = null;
    this.step = 'idle';
  }

  setError(message) {
    this.mics.forEach(closeMic);
    this.mics = [];
    this.step = 'error';
    this.error = message;
  }
}
