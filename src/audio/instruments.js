// 兩種樂器的音色參數。換樂器、調音色只要改這個檔案（CLAUDE.md：每種樂器是一組可替換的參數，不要寫死）。
// 這些數字只是起點，要開喇叭邊聽邊調。設計見 docs/superpowers/specs/2026-12-27-sound-design.md「兩種樂器」
//
// 欄位：
//   wave            波形：'sine'、'triangle'、'sawtooth'、'square'
//   octave          八度：1 ＝ 高八度發聲（畫面和判定不受影響，只有聲音變高）
//   volume          整體音量（0–1）
//   filterLow/High  低通濾波截止頻率（Hz）：吹氣剛過門檻時是 filterLow，吹滿是 filterHigh（越用力越亮）
//   noise           一直存在的氣音雜訊音量（0 ＝ 沒有）
//   noiseHighpass   氣音雜訊只留這個頻率以上（Hz），聽起來像「嘶」
//   nasal           鼻音：一個中頻加強的濾波 { freq: Hz, gain: dB, q }，沒有就是 null
//   vibrato         顫音 { rate: 每秒幾次, cents: 上下幾音分 }，沒有就是 null
//   attackNoise     起音氣音：開始吹的那一下的一小段雜訊 { seconds, freq: Hz, level }，沒有就是 null
//   screamBreath    吹氣超過這個值開始「尖叫」（加破音），沒有就是 null
//   screamAmount    吹滿 100 時的尖叫量（破音比例 0–1）

/** 1P 直笛：接近三角波、泛音很少、一點點氣音；高八度發聲（真的高音直笛就在這個音域）；吹太用力會尖叫 */
export const RECORDER = {
  name: '直笛',
  wave: 'triangle',
  octave: 1,
  volume: 0.5,
  filterLow: 2000,
  filterHigh: 5000,
  noise: 0.04,
  noiseHighpass: 3000,
  nasal: null,
  vibrato: null,
  attackNoise: null,
  screamBreath: 90,
  screamAmount: 0.6,
};

/** 2P 薩克斯風：鋸齒波加低通、中頻鼻音、慢速顫音、起音時的氣音；合成只能做到「有那個感覺」 */
export const SAX = {
  name: '薩克斯風',
  wave: 'sawtooth',
  octave: 0,
  volume: 0.45,
  filterLow: 900,
  filterHigh: 2600,
  noise: 0,
  noiseHighpass: 3000,
  nasal: { freq: 1200, gain: 6, q: 2 },
  vibrato: { rate: 5, cents: 8 },
  attackNoise: { seconds: 0.08, freq: 1500, level: 0.3 },
  screamBreath: null,
  screamAmount: 0,
};

/** 每位玩家用哪個樂器：[1P, 2P] */
export const INSTRUMENTS = [RECORDER, SAX];
