// 遊戲流程：開始一局、每一幀更新判定和畫面、歌曲結束時通知結算。
//
// 時鐘用 AudioContext.currentTime（秒），不用 performance.now()：
// CLAUDE.md 規定伴奏要用 AudioContext 的時鐘同步，現在就用，之後加伴奏時判定不用改。
// 瀏覽器規定 AudioContext 要在使用者點擊後才能啟動，所以 start() 要由「開始」按鈕呼叫。
// AudioContext 是整個遊戲共用的（麥克風也用它），見 src/audio/context.js。
//
// 聲音由 AudioEngine（src/audio/engine.js）負責，Game 只告訴它：什麼時候開始（排程伴奏）、
// 每一幀更新（判定完之後）、什麼時候停（結算）。沒有傳 audio 也能玩（測試時就是這樣）。

import { getAudioContext } from '../audio/context.js';
import { buildTimedNotes } from './chart.js';
import { buildTrack, trackDuration } from './track.js';
import { drawFrame } from '../ui/render.js';
import { FaceState } from '../ui/feedback.js';

export class Game {
  /**
   * @param canvas   要畫的 <canvas>
   * @param chart    譜面（例如 TWINKLE）
   * @param config   設定（CONFIG）
   * @param players  [Player, Player]
   * @param onFinish 歌曲結束時呼叫，參數是兩位玩家的結果 [{ rate: 命中率 0–1, maxCombo, counts: { perfect, good, bad, miss } }, …]
   * @param audio    聲音總管（AudioEngine），沒有就是 null（靜音）
   */
  constructor({ canvas, chart, config, players, onFinish, audio = null }) {
    this.ctx = canvas.getContext('2d');
    this.config = config;
    this.players = players;
    this.onFinish = onFinish;
    this.audio = audio;
    // 每位玩家一條題目曲線：音符 → 秒 → 接成連續曲線（見 track.js）
    this.tracksByPlayer = chart.parts.map(part => buildTrack(buildTimedNotes(part, chart.bpm), config));
    this.duration = Math.max(...this.tracksByPlayer.map(trackDuration));
    this.view = { width: canvas.clientWidth, height: canvas.clientHeight };
    this.characters = []; // 人物圖（main.js 載入後用 setCharacters 交進來）
    this.faceStates = players.map(() => new FaceState(config)); // 每位玩家角落的表情（見 feedback.js）
    this.audioCtx = null;
    this.running = false;
    this.frame = this.frame.bind(this); // requestAnimationFrame 呼叫時 this 才會指向這個物件
  }

  /** 視窗大小改變時由 main.js 呼叫（單位：CSS 像素） */
  setView(width, height) {
    this.view = { width, height };
  }

  /** 人物圖：[1P, 2P]，每個是 { image, outlet, mirror }。圖片可以還沒載入完成，render.js 每幀會檢查 */
  setCharacters(list) {
    this.characters = list;
  }

  /** 開始一局（第一次或再玩一次都呼叫這個） */
  async start() {
    this.audioCtx = getAudioContext();
    await this.audioCtx.resume();
    // 伴奏還沒解碼完就等它（頁面打開時已經開始載入，通常早就好了；失敗也會馬上回來）。
    // 最多等 accompanimentMaxWait 秒：網路卡住時不會停在空白畫面，這局就沒有伴奏（下一局會有）
    if (this.audio) {
      let timer;
      const timeout = new Promise(resolve => { timer = setTimeout(resolve, this.config.accompanimentMaxWait * 1000); });
      await Promise.race([this.audio.load(), timeout]);
      clearTimeout(timer);
    }
    // 留 0.1 秒讓瀏覽器排程，伴奏才會準時從頭播。伴奏的第 0 秒 ＝ 歌曲時間 -leadIn（預備拍開始）
    this.startTime = this.audioCtx.currentTime + 0.1;
    this.audio?.startSong(this.startTime);
    this.players.forEach((p, i) => p.reset(this.tracksByPlayer[i], this.config));
    this.faceStates.forEach(f => f.reset());
    this.prevTime = this.songTime();
    if (!this.running) {
      this.running = true;
      requestAnimationFrame(this.frame);
    }
  }

  /** 歌曲時間（秒）：預備時間內是負的，0 是第一拍 */
  songTime() {
    return this.audioCtx.currentTime - this.startTime - this.config.leadIn;
  }

  /** 每一幀：判定 → 聲音 → 畫面 → 檢查是否結束 */
  frame() {
    if (!this.running) return;
    const t = this.songTime();
    this.players.forEach((p, i) => p.update(this.tracksByPlayer[i], this.prevTime, t, this.config));
    // 聲音：用判定剛讀到的輸入（player.last）決定每位玩家這一幀的聲音
    this.audio?.update(this.players, this.tracksByPlayer, t, t - this.prevTime);
    this.prevTime = t;

    // 角落表情：照最近一次判定換（至少停一下，避免閃爍）
    const faces = this.faceStates.map((f, i) => f.update(this.players[i].lastGrade, t));

    drawFrame(this.ctx, this.view, {
      tracksByPlayer: this.tracksByPlayer,
      faces,
      players: this.players,
      t,
      config: this.config,
      characters: this.characters,
    });

    if (t > this.duration + this.config.endPadding) {
      this.running = false;
      this.audio?.stopSong();  // 伴奏淡出、兩人的聲音靜音
      this.onFinish(this.players.map((p, i) => ({
        rate: p.hitRate(this.tracksByPlayer[i]),
        maxCombo: p.maxCombo,
        counts: { ...p.counts },
      })));
      return;
    }
    requestAnimationFrame(this.frame);
  }
}
