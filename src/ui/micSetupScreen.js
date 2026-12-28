// 麥克風設定畫面：顯示目前步驟的提示、每支麥克風的音量條，以及「重來」「播放測試聲」「取消」「完成」按鈕。
// 流程（哪一步、哪一支是 1P）都在 src/input/micSetup.js 的 MicSetupFlow，這裡只負責畫和按鈕。
// 音量條用一般的 <div>（寬度＝音量），跟 tools/mic_test.html 一樣；有自己的 requestAnimationFrame 迴圈，關掉畫面就停。

import { getAudioContext } from '../audio/context.js';
import { MicSetupFlow } from '../input/micSetup.js';

/** 每一步的提示文字（error 時改顯示 flow.error） */
const PROMPTS = {
  idle: '',
  opening: '正在開啟麥克風…（瀏覽器詢問時請按允許）',
  calibrate: '① 請保持安靜 2 秒……',
  assign1: '② 請對著 1P 的麥克風吹氣',
  assign2: '③ 請對著 2P 的麥克風吹氣',
  test: '④ 試吹看看。超過門檻線時條會變成玩家顏色；試吹不容易超過門檻，可能是量底噪時有聲音，請按重來。'
    + '再按「播放測試聲」：播放時條不可以碰到門檻線，碰到請把喇叭轉小聲或拿遠一點',
};

/** 音量條：-70～0 dB 對應 0～100%（跟 mic_test.html 一樣） */
const dbToPct = db => Math.max(0, Math.min(100, ((db + 70) / 70) * 100));

export class MicSetupScreen {
  /**
   * @param root     設定畫面的元素（#micSetupScreen），裡面要有 #micSetupPrompt、#micSetupLevels 和三個按鈕
   * @param onDone   按「完成」時呼叫，參數是設定結果（breath.js 的存檔格式）
   * @param onCancel 按「取消」時呼叫
   * @param onSoundTest 按「播放測試聲」時呼叫（main.js 傳 AudioEngine 的 playTest；檢查喇叭的聲音會不會被當成吹氣）
   * @param createFlow 建立設定流程（測試時換成假的；瀏覽器裡不用傳）
   */
  constructor({ root, onDone, onCancel, onSoundTest = null, createFlow = () => new MicSetupFlow() }) {
    this.createFlow = createFlow;
    this.root = root;
    this.prompt = root.querySelector('#micSetupPrompt');
    this.levelsBox = root.querySelector('#micSetupLevels');
    this.btnDone = root.querySelector('#btnMicDone');
    this.btnSoundTest = root.querySelector('#btnSoundTest');
    this.flow = null;
    this.raf = 0;
    this.rows = new Map();  // deviceId → 這一列的元素
    this.rowsKey = '';      // 目前畫的是哪些列（步驟或麥克風變了才重建）
    this.frame = this.frame.bind(this);

    // 每個按鈕都順便 resume()：瀏覽器要使用者點擊後 AudioContext 才會開始跑
    root.querySelector('#btnMicRetry').addEventListener('click', () => {
      getAudioContext().resume();
      this.flow?.begin();
    });
    this.btnSoundTest.addEventListener('click', () => {
      getAudioContext().resume();
      onSoundTest?.();
    });
    root.querySelector('#btnMicCancel').addEventListener('click', () => onCancel());
    this.btnDone.addEventListener('click', () => {
      if (this.flow?.step === 'test') onDone(this.flow.result());
    });
  }

  /**
   * 打開設定畫面，從頭開始。
   * 已經開著時再呼叫（例如焦點還在「設定麥克風」按鈕上，又按了空白鍵／Enter）：先關掉舊的流程和它開的麥克風，
   * 不然舊的那組麥克風會一直開著。也讓焦點離開開始畫面的按鈕，避免空白鍵／Enter 再按到它們。
   */
  open() {
    this.flow?.close();
    document.activeElement?.blur();
    this.root.hidden = false;
    getAudioContext().resume();
    this.flow = this.createFlow();
    this.flow.begin();
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  /** 停止迴圈、關掉設定流程開的所有麥克風（隱藏畫面由 main.js 的 hide() 負責） */
  close() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.flow?.close();
    this.flow = null;
  }

  frame() {
    // 時間用 performance.now()，不用 AudioContext.currentTime：AudioContext 還沒開始跑時 currentTime 不會前進。
    // AudioContext 沒在跑時也先不量（讀到的都是 -100，會把底噪量錯）
    if (getAudioContext().state === 'running') this.flow.update(performance.now() / 1000);
    this.render();
    this.raf = requestAnimationFrame(this.frame);
  }

  render() {
    const flow = this.flow;
    this.prompt.textContent = flow.step === 'error' ? flow.error : PROMPTS[flow.step];
    this.btnDone.disabled = flow.step !== 'test';
    this.btnSoundTest.hidden = flow.step !== 'test';  // 試吹步驟（門檻已經量好）才能測

    const levels = flow.levels();
    const key = flow.step + '|' + levels.map(l => l.deviceId).join(',');
    if (key !== this.rowsKey) this.buildRows(levels);

    levels.forEach(level => {
      const row = this.rows.get(level.deviceId);
      const over = level.thresholdDb !== null && level.db > level.thresholdDb;
      row.who.textContent = level.player === null ? '' : `${level.player + 1}P`;
      row.fill.style.width = dbToPct(level.db) + '%';
      // 分配好的麥克風超過門檻時用玩家顏色，其他用灰色
      row.bar.className = 'bar' + (over && level.player !== null ? ` p${level.player + 1}` : '');
      row.mark.hidden = level.thresholdDb === null;
      if (level.thresholdDb !== null) row.mark.style.left = dbToPct(level.thresholdDb) + '%';
      row.value.textContent = level.thresholdDb === null
        ? `${level.db.toFixed(0)} dB`
        : `${level.db.toFixed(0)} dB（門檻 ${level.thresholdDb.toFixed(0)}）`;
      const weak = level.player !== null && flow.assigned[level.player]?.weak;
      row.weak.hidden = !weak;
    });
  }

  /** 重建每支麥克風的一列：名稱、音量條（含門檻標記）、數字、「收音太小聲」提示 */
  buildRows(levels) {
    this.rows.clear();
    this.levelsBox.replaceChildren(...levels.map(level => {
      const row = document.createElement('div');
      row.className = 'level';
      row.innerHTML = `
        <div class="name"><span><b class="who"></b><span class="label"></span></span><span class="value"></span></div>
        <div class="bar"><i></i><span class="mark"></span></div>
        <div class="weak" hidden>這支收音太小聲，可以靠近一點再吹</div>`;
      row.querySelector('.label').textContent = level.label || '（沒有名稱的麥克風）';
      this.rows.set(level.deviceId, {
        who: row.querySelector('.who'),
        value: row.querySelector('.value'),
        bar: row.querySelector('.bar'),
        fill: row.querySelector('.bar > i'),
        mark: row.querySelector('.mark'),
        weak: row.querySelector('.weak'),
      });
      return row;
    }));
    this.rowsKey = this.flow.step + '|' + levels.map(l => l.deviceId).join(',');
  }
}
