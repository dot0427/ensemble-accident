// 遊戲的所有可調數值都集中在這裡，之後邊玩邊調只要改這個檔案。
// 每個值的來源與理由見 docs/superpowers/specs/2026-12-10-core-gameplay-design.md

export const CONFIG = {
  leadIn: 2,              // 預備時間（秒）：第一個音符從畫面邊緣走到偵測條要多久，也決定捲動速度
  barX: [0.3, 0.7],       // 偵測條位置（畫面寬度的比例）：[1P, 2P]
  pitchTolerance: 0.06,   // 音高容許誤差（pitch 0–1 的單位，約 0.8 個半音）
  breathThreshold: 50,    // 吹氣門檻（breath 0–100）：大於等於這個值才算有吹氣
  maxDt: 0.1,             // 一幀最多補算幾秒：切換分頁回來時，不會一次灌進一大段
  // 鍵盤 上／下 的速度「按越久越快」（pitch 0–1 的單位／秒）：輕點可以微調，按住不放來得及大跳音
  keyboardPitchSpeedMin: 1,     // 剛按下的速度
  keyboardPitchSpeedMax: 3,     // 按住夠久之後的最高速度
  keyboardPitchAccelTime: 0.3,  // 從最低速加速到最高速要幾秒
  midiLow: 58,            // pitch 0 對應的 MIDI 音高（A#3）
  midiHigh: 71,           // pitch 1 對應的 MIDI 音高（B4）
  endPadding: 1,          // 最後一個音符結束後，再等幾秒進入結算
};
