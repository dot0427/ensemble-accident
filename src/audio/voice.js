// 一位玩家的聲音：遊戲開始時建好一組 Web Audio 節點，整局都不關，每一幀只調整數值（使用者選的做法 A）。
// 設計見 docs/superpowers/specs/2026-12-27-sound-design.md「聲音的結構」
//
//   OscillatorNode（波形）─→ 低通濾波 ─→ [鼻音濾波（薩克斯風）] ─┐
//      ↑ 顫音 LFO（薩克斯風）  ↑                                  │
//   氣音雜訊（直笛）───────────┘          起音氣音（薩克斯風）──→ 合流
//                                                                 ↓
//                                        ┌──── 乾聲 ────┐
//                                        └→ 破音 → 濕聲 ─┤（破音量決定乾濕比例）
//                                                        ↓
//                                                音量 out → limiter → 喇叭
//
// 所有數值都用 setTargetAtTime 平滑跟上（時間常數 soundGlide），切換時才不會「啪」一聲。

import { CONFIG } from '../game/config.js';
import { SOUND, breathToVolume, breathToCutoff, screamAmountFor } from './sound.js';

/** 破音的曲線：把波形壓扁（越大聲壓越多），k 越大越破 */
function makeDistortionCurve(k = 50, points = 1024) {
  const curve = new Float32Array(points);
  for (let i = 0; i < points; i++) {
    const x = (i / (points - 1)) * 2 - 1;  // -1 到 1
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}

/** 1 秒的白噪音（隨機數），氣音和起音氣音都用它重複播放 */
function makeNoiseBuffer(ctx) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** 播放噪音的節點（一直循環播放，音量由後面的 GainNode 控制） */
function makeNoiseSource(ctx, buffer) {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.start();
  return source;
}

export class Voice {
  /**
   * @param ctx         AudioContext
   * @param preset      樂器參數（instruments.js 的 RECORDER 或 SAX）
   * @param destination 聲音要接到哪裡（AudioEngine 的 limiter）
   */
  constructor(ctx, preset, destination, config = CONFIG) {
    this.ctx = ctx;
    this.preset = preset;
    this.config = config;
    this.sounding = false;  // 上一幀有沒有出聲（判斷「從靜音開始出聲」用）

    // 波形
    this.osc = ctx.createOscillator();
    this.osc.type = preset.wave;
    this.osc.start();

    // 低通濾波：吹越用力截止頻率越高（越亮）
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = preset.filterLow;
    this.osc.connect(this.filter);

    // 合流點：音色處理完的聲音和起音氣音在這裡會合，再分成乾聲、濕聲
    this.mix = ctx.createGain();
    let toneEnd = this.filter;
    if (preset.nasal) {
      // 鼻音：把某個中頻加強（peaking 濾波）
      const nasal = ctx.createBiquadFilter();
      nasal.type = 'peaking';
      nasal.frequency.value = preset.nasal.freq;
      nasal.gain.value = preset.nasal.gain;
      nasal.Q.value = preset.nasal.q;
      toneEnd.connect(nasal);
      toneEnd = nasal;
    }
    toneEnd.connect(this.mix);

    // 顫音：一個很慢的 oscillator（LFO）去推動主波形的 detune（音分）
    if (preset.vibrato) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = preset.vibrato.rate;
      const depth = ctx.createGain();
      depth.gain.value = preset.vibrato.cents;
      lfo.connect(depth);
      depth.connect(this.osc.detune);
      lfo.start();
    }

    // 氣音雜訊和起音氣音共用一段噪音
    const needNoise = preset.noise > 0 || preset.attackNoise;
    const noiseBuffer = needNoise ? makeNoiseBuffer(ctx) : null;

    // 氣音雜訊（一直有，很小聲）：噪音 → 高通（只留「嘶」）→ 音量 → 進低通濾波
    this.noiseGain = null;
    if (preset.noise > 0) {
      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = preset.noiseHighpass;
      this.noiseGain = ctx.createGain();
      this.noiseGain.gain.value = 0;
      makeNoiseSource(ctx, noiseBuffer).connect(highpass);
      highpass.connect(this.noiseGain);
      this.noiseGain.connect(this.filter);
    }

    // 起音氣音（開始吹的那一下）：噪音 → 帶通 → 音量（平常 0）→ 合流
    this.attackGain = null;
    if (preset.attackNoise) {
      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = preset.attackNoise.freq;
      this.attackGain = ctx.createGain();
      this.attackGain.gain.value = 0;
      makeNoiseSource(ctx, noiseBuffer).connect(bandpass);
      bandpass.connect(this.attackGain);
      this.attackGain.connect(this.mix);
    }

    // 乾聲（原本的聲音）和濕聲（破音過的聲音），兩個加起來是 1
    this.dry = ctx.createGain();
    this.dry.gain.value = 1;
    this.shaper = ctx.createWaveShaper();
    this.shaper.curve = makeDistortionCurve();
    this.shaper.oversample = '4x';
    this.wet = ctx.createGain();
    this.wet.gain.value = 0;
    this.mix.connect(this.dry);
    this.mix.connect(this.shaper);
    this.shaper.connect(this.wet);

    // 最後的音量（靜音時是 0）
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.dry.connect(this.out);
    this.wet.connect(this.out);
    this.out.connect(destination);
  }

  /**
   * 每一幀呼叫一次，把聲音調成這一刻該有的樣子。
   * @param mode      聲音模式（sound.js 的 SOUND）
   * @param frequency 頻率（Hz），已經包含樂器的八度
   * @param breath    吹氣值 0–100
   * @param time      AudioContext 的時間（通常是 ctx.currentTime）
   */
  update({ mode, frequency, breath }, time) {
    const glide = this.config.soundGlide;
    const preset = this.preset;
    const sounding = mode !== SOUND.SILENT;
    const startNow = sounding && !this.sounding;  // 這一幀才從靜音變成出聲

    // 音量
    const volume = sounding ? preset.volume * breathToVolume(breath, this.config) : 0;
    this.out.gain.setTargetAtTime(volume, time, glide);

    // 破音量：破音模式全開；正常聲音時只有直笛吹太用力才有（尖叫）
    let dist = 0;
    if (mode === SOUND.DISTORTED) dist = 1;
    else if (sounding) dist = screamAmountFor(breath, preset);
    this.wet.gain.setTargetAtTime(dist, time, glide);
    this.dry.gain.setTargetAtTime(1 - dist, time, glide);

    // 音色亮暗
    this.filter.frequency.setTargetAtTime(breathToCutoff(breath, preset, this.config), time, glide);
    if (this.noiseGain) this.noiseGain.gain.setTargetAtTime(sounding ? preset.noise : 0, time, glide);

    // 音高：剛開始出聲時直接跳到位（不然會聽到從上一次的音高滑過來），之後平滑跟上
    if (startNow) {
      this.osc.frequency.cancelScheduledValues(time);
      this.osc.frequency.setValueAtTime(frequency, time);
    } else {
      this.osc.frequency.setTargetAtTime(frequency, time, glide);
    }

    // 起音氣音：開始吹的那一下「噗」一聲，很快淡掉
    if (startNow && this.attackGain) {
      const attack = preset.attackNoise;
      this.attackGain.gain.cancelScheduledValues(time);
      this.attackGain.gain.setValueAtTime(attack.level, time);
      this.attackGain.gain.setTargetAtTime(0, time, attack.seconds / 3);
    }

    this.sounding = sounding;
  }

  /** 在 time 時平滑靜音（結算、測試聲結束時用）；之後再出聲會重新起音 */
  silence(time) {
    const glide = this.config.soundGlide;
    this.out.gain.setTargetAtTime(0, time, glide);
    if (this.noiseGain) this.noiseGain.gain.setTargetAtTime(0, time, glide);
    this.sounding = false;
  }
}
