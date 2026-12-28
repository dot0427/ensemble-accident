// 聲音的規則：什麼時候發什麼聲音、音高怎麼換成頻率、吹氣怎麼換成音量和音色。
// 設計見 docs/superpowers/specs/2026-12-27-sound-design.md
//
// 這個檔案只做計算，不碰 Web Audio，可以用 node --test 自動測試。
// 真正發聲的節點在 voice.js，把這些算好的值套上去。

import { CONFIG } from '../game/config.js';

/** 聲音模式：每位玩家每一幀是其中一種 */
export const SOUND = {
  SILENT: 'silent',        // 靜音：沒吹氣（漏吹、待機）
  TONE: 'tone',            // 正常：發出玩家當下的音高（音高偏掉時就是走音）
  DISTORTED: 'distorted',  // 破音：休止中連續吹超過 soundWrongGrace 秒
};

/**
 * 決定聲音模式。要記住「休止中已經連續吹了多久」，所以每位玩家一個物件。
 *
 * 規則（使用者決定）：
 *   沒吹氣 → 靜音
 *   有吹氣、這一刻有題目 → 正常（音高對不對都一樣，偏掉就是走音）
 *   有吹氣、這一刻沒有題目 → 吹不到 soundWrongGrace 秒還是正常（句尾多吹一點點聽起來是自然延續），超過才破音
 */
export class SoundModeTracker {
  constructor(config = CONFIG) {
    this.config = config;
    this.wrongTime = 0;  // 休止中已經連續吹了幾秒
  }

  /** 開新的一局時歸零 */
  reset() {
    this.wrongTime = 0;
  }

  /**
   * 每一幀呼叫一次。
   * @param blowing   有沒有吹氣（judge.js 的 isBlowing）
   * @param hasTarget 這一刻有沒有題目（sampleTrack 不是 null）
   * @param dt        和上一幀差幾秒
   */
  update(blowing, hasTarget, dt) {
    if (blowing && !hasTarget) {
      this.wrongTime += dt;
    } else {
      this.wrongTime = 0;  // 停止吹氣、或題目出現了，重新計時
    }
    if (!blowing) return SOUND.SILENT;
    return this.wrongTime >= this.config.soundWrongGrace ? SOUND.DISTORTED : SOUND.TONE;
  }
}

/**
 * 遊戲的音高（pitch 0–1）換成頻率（Hz）。
 * pitch 先換回 MIDI 音高（midiLow–midiHigh），再用「A4 = 440 Hz，每高一個半音乘 2 的 1/12 次方」換成頻率；
 * octave 是樂器的八度設定：1 就是高八度（頻率乘 2），直笛用這個。
 */
export function pitchToFrequency(pitch, octave = 0, config = CONFIG) {
  const midi = config.midiLow + pitch * (config.midiHigh - config.midiLow);
  return 440 * 2 ** ((midi - 69) / 12) * 2 ** octave;
}

/** 吹氣在「門檻 → 100」之間走了幾成（夾在 0–1）：門檻以下是 0，100 以上是 1 */
function breathAmount(breath, config) {
  const u = (breath - config.breathThreshold) / (100 - config.breathThreshold);
  return Math.max(0, Math.min(1, u));
}

/** 吹氣 → 音量倍率：門檻是 0.5、吹滿是 1.0（再乘上樂器自己的 volume） */
export function breathToVolume(breath, config = CONFIG) {
  return 0.5 + 0.5 * breathAmount(breath, config);
}

/** 吹氣 → 低通濾波的截止頻率：吹越用力，聲音越亮（filterLow → filterHigh） */
export function breathToCutoff(breath, preset, config = CONFIG) {
  return preset.filterLow + breathAmount(breath, config) * (preset.filterHigh - preset.filterLow);
}

/**
 * 「吹太用力」的尖叫量（0 → screamAmount）：吹氣超過 screamBreath 之後，越接近 100 越多破音。
 * 沒有設定 screamBreath 的樂器（薩克斯風）永遠是 0。
 */
export function screamAmountFor(breath, preset) {
  if (preset.screamBreath == null) return 0;
  const u = (breath - preset.screamBreath) / (100 - preset.screamBreath);
  return Math.max(0, Math.min(1, u)) * preset.screamAmount;
}
