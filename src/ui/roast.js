// 結算時的一句吐槽：依命中率分 4 段，每段隨機挑一句。
// ⚠️ 句子都是暫定的，請組員之後換掉（直接改下面的陣列就好，句數不限，每段至少 3 句）

export const ROASTS = {
  // 80% 以上
  excellent: [
    '這不是合奏事故，這是合奏奇蹟。',
    '你們是不是偷偷練過？',
    '音樂老師看到會落淚（感動的那種）。',
  ],
  // 50%–80%
  good: [
    '有在努力，聽得出來是同一首歌。',
    '小星星：我還算認得出自己。',
    '再練幾次就能去街頭賣藝了。',
  ],
  // 20%–50%
  poor: [
    '小星星閃得有點心虛。',
    '你們是在合奏，還是在各自表述？',
    '鄰居已經開始敲牆了。',
  ],
  // 20% 以下
  disaster: [
    '這是今天最大的合奏事故。',
    '小星星已經掉下來了。',
    '恭喜解鎖新曲風：前衛噪音。',
  ],
};

/**
 * 依命中率挑一句吐槽。
 * @param rate   命中率 0–1
 * @param random 產生 0–1 隨機數的函式（測試時可以換成固定值）
 */
export function pickRoast(rate, random = Math.random) {
  let band;
  if (rate >= 0.8) band = ROASTS.excellent;
  else if (rate >= 0.5) band = ROASTS.good;
  else if (rate >= 0.2) band = ROASTS.poor;
  else band = ROASTS.disaster;
  return band[Math.floor(random() * band.length)];
}
