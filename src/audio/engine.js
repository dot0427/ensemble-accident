// 聲音總管：兩位玩家的聲音（Voice）、共用的 limiter、伴奏的載入與播放、麥克風設定畫面的測試聲。
// 設計見 docs/superpowers/specs/2026-12-27-sound-design.md
//
// Game 只要告訴它四件事：載入（load）、什麼時候開始（startSong）、每一幀更新（update）、什麼時候停（stopSong）。
// 判定和計分不知道聲音的存在；這裡只讀判定的結果（玩家的 last 輸入和題目曲線）。
//
// 接線：
//   兩位玩家的 Voice → limiter（壓住兩人疊加的音量）→ 喇叭
//   伴奏 → 伴奏音量 → 喇叭（不經過 limiter，避免玩家一吹氣伴奏就被壓小）

import { CONFIG } from '../game/config.js';
import { isBlowing } from '../game/judge.js';
import { sampleTrack } from '../game/track.js';
import { getAudioContext } from './context.js';
import { INSTRUMENTS } from './instruments.js';
import { SOUND, SoundModeTracker, pitchToFrequency } from './sound.js';
import { Voice } from './voice.js';

/** limiter 的設定（起點，邊聽邊調）：門檻低、壓縮比高、反應快，超過門檻的音量幾乎全部壓掉 */
const LIMITER = { threshold: -12, ratio: 20, knee: 0, attack: 0.003, release: 0.1 };

export class AudioEngine {
  /**
   * @param ctx         AudioContext（測試時換成假的）
   * @param instruments 每位玩家的樂器 [1P, 2P]
   * @param fetchFn     載入檔案用的函式（測試時換成假的）
   */
  constructor({ ctx = getAudioContext(), config = CONFIG, instruments = INSTRUMENTS, fetchFn = url => fetch(url) } = {}) {
    this.ctx = ctx;
    this.config = config;
    this.instruments = instruments;
    this.fetchFn = fetchFn;
    this.buffer = null;       // 解碼好的伴奏；載入失敗或還沒載入完是 null
    this.loading = null;      // load() 的 Promise（只載入一次）
    this.voices = null;       // 每位玩家一個 Voice（第一次要發聲時才建立）
    this.trackers = null;     // 每位玩家一個 SoundModeTracker
    this.accompaniment = null; // 正在播的伴奏 { source, gain }

    this.limiter = ctx.createDynamicsCompressor();
    for (const [name, value] of Object.entries(LIMITER)) this.limiter[name].value = value;
    this.limiter.connect(ctx.destination);
  }

  /**
   * 載入並解碼伴奏。頁面打開時就呼叫，按開始時再 await 一次（已經載完就馬上回來）。
   * 失敗時只在 Console 警告，遊戲照常（沒有伴奏），這個 Promise 不會失敗。
   */
  load() {
    if (!this.loading) {
      this.loading = (async () => {
        try {
          const response = await this.fetchFn(this.config.accompanimentSrc);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          this.buffer = await this.ctx.decodeAudioData(await response.arrayBuffer());
        } catch (err) {
          console.warn('伴奏載入失敗，遊戲照常但沒有伴奏：', err);
          this.buffer = null;
        }
      })();
    }
    return this.loading;
  }

  /** 第一次要發聲時才建立兩組 Voice（AudioContext 要先存在） */
  ensureVoices() {
    if (this.voices) return;
    this.voices = this.instruments.map(preset => new Voice(this.ctx, preset, this.limiter, this.config));
    this.trackers = this.instruments.map(() => new SoundModeTracker(this.config));
  }

  /** 取消兩組 Voice 已經排好、還沒發生的音量變化（例如測試聲排好的「4 秒後靜音」） */
  cancelScheduled(time) {
    for (const voice of this.voices) voice.out.gain.cancelScheduledValues(time);
  }

  /**
   * 播伴奏。先停掉正在播的那一份（不會兩份疊在一起）。沒有伴奏（載入失敗）就什麼都不做。
   * @param when   什麼時候開始播（AudioContext 時間）
   * @param stopAt 什麼時候停（null ＝ 播到結束）
   * @param offset 從伴奏的第幾秒開始播（0 ＝ 從頭，包含預備拍）
   */
  playAccompaniment(when, stopAt = null, offset = 0) {
    this.stopAccompaniment(0);
    if (!this.buffer) return;
    const source = this.ctx.createBufferSource();
    source.buffer = this.buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = this.config.accompanimentGain;
    source.connect(gain);
    gain.connect(this.ctx.destination);
    source.start(when, offset);
    if (stopAt !== null) source.stop(stopAt);
    this.accompaniment = { source, gain };
  }

  /** 伴奏在 fade 秒內淡出並停止（fade 0 ＝ 立刻停） */
  stopAccompaniment(fade) {
    if (!this.accompaniment) return;
    const { source, gain } = this.accompaniment;
    const now = this.ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + fade);
    source.stop(now + fade);
    this.accompaniment = null;
  }

  /**
   * 開始一局：聲音模式的計時歸零，伴奏排在 startTime 開始播。
   * startTime 是 AudioContext 時間，伴奏的第 0 秒 ＝ 歌曲時間 -leadIn（4 下預備拍），第一個和弦 ＝ 歌曲時間 0。
   */
  startSong(startTime) {
    this.ensureVoices();
    this.cancelScheduled(this.ctx.currentTime);
    for (const tracker of this.trackers) tracker.reset();
    this.playAccompaniment(startTime);
  }

  /**
   * 每一幀呼叫一次：每位玩家算出聲音模式，更新他的 Voice。
   * @param players 兩位玩家（讀 player.last：這一幀的 { breath, pitch, active }）
   * @param tracks  兩條題目曲線（判斷這一刻有沒有題目）
   * @param t       歌曲時間（秒）
   * @param dt      和上一幀差幾秒（最多算 maxDt，切換分頁回來時不會一次累積很久而馬上破音）
   */
  update(players, tracks, t, dt) {
    this.ensureVoices();
    const step = Math.max(0, Math.min(dt, this.config.maxDt));
    const now = this.ctx.currentTime;
    players.forEach((player, i) => {
      const input = player.last;
      const hasTarget = sampleTrack(tracks[i], t) !== null;
      const mode = this.trackers[i].update(isBlowing(input, this.config), hasTarget, step);
      const frequency = pitchToFrequency(input.pitch, this.instruments[i].octave, this.config);
      this.voices[i].update({ mode, frequency, breath: input.breath }, now);
    });
  }

  /** 結算：伴奏淡出、兩組聲音平滑靜音 */
  stopSong(fade = 0.3) {
    this.stopAccompaniment(fade);
    if (!this.voices) return;
    const now = this.ctx.currentTime;
    for (const voice of this.voices) voice.silence(now);
  }

  /**
   * 麥克風設定畫面的「播放測試聲」：播遊戲中最容易被麥克風當成吹氣的聲音，播 soundTestSeconds 秒。
   * 工作人員看音量條有沒有碰到門檻線。為了測到最壞的情況：
   *   - 兩個樂器同時發出最低音（薩克斯風最低的音就在麥克風偵測的 250 Hz 以下）
   *   - 吹氣 100（麥克風吹滿時最大聲）
   *   - 前半段正常聲音、後半段破音（破音的低頻比正常聲音多）
   *   - 伴奏從第一個和弦開始（跳過預備拍：預備拍是高音，幾乎沒有低頻）
   */
  playTest() {
    this.ensureVoices();
    const now = this.ctx.currentTime;
    const seconds = this.config.soundTestSeconds;
    const half = now + seconds / 2;
    const end = now + seconds;
    this.cancelScheduled(now);
    this.voices.forEach((voice, i) => {
      const frequency = pitchToFrequency(0, this.instruments[i].octave, this.config);
      voice.update({ mode: SOUND.TONE, frequency, breath: 100 }, now);
      voice.update({ mode: SOUND.DISTORTED, frequency, breath: 100 }, half);  // 排在後半段開始時
      voice.silence(end);
    });
    this.playAccompaniment(now, end, this.config.leadIn);
  }
}
