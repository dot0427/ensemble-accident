// 每個音的判定：PERFECT／GOOD／BAD／MISS、Combo、各判定的次數。
// 規則見 docs/superpowers/specs/2026-12-28-feedback-design.md「判定規則」（使用者 2026-12-28 決定）
//
// 這個檔案只做計算，不碰畫面，可以用 node --test 自動測試。
// 判定只是視覺回饋，不影響命中率（命中率還是 judge.js 的 hitRate）。
//
// 做法：每一幀把這一幀的資料（有沒有吹、音高、哪些時間亮了）加到「和這一幀重疊的音」上，
// 音結束的那一幀再依累積的資料給判定。
// 亮的時間用的是 judgeFrame 給的 lit，和命中率（player.lit）是同一份資料，兩邊不會對不起來。
// 每個音只算自己的時間範圍 [start, end)，音和音之間的滑音不判定。

import { CONFIG } from './config.js';

export const GRADE = {
  PERFECT: 'perfect',
  GOOD: 'good',
  BAD: 'bad',    // 有吹氣，但亮不到一半（吹錯音、太早或太晚）
  MISS: 'miss',  // 這個音沒吹（或只吹了不到 gradeMinBlow 秒）
};

// 浮點數誤差容許值：剛好在門檻上的值（例如 0.8）要算過
const EPSILON = 1e-9;

/**
 * 依一個音的統計給判定。
 * @param duration    音的長度（秒）
 * @param litSeconds  這個音裡亮了幾秒
 * @param errorSum    Σ（亮的秒數 × 音高誤差），除以 litSeconds 就是亮的時候的平均誤差
 * @param blowSeconds 這個音裡吹了幾秒（不管有沒有對準）
 */
export function gradeNote({ duration, litSeconds, errorSum, blowSeconds }, config = CONFIG) {
  const litRatio = litSeconds / duration;
  const error = litSeconds > 0 ? errorSum / litSeconds : Infinity;
  if (litRatio >= config.gradePerfectLit - EPSILON && error <= config.gradePerfectError + EPSILON) return GRADE.PERFECT;
  if (litRatio >= config.gradeGoodLit - EPSILON) return GRADE.GOOD;
  if (blowSeconds >= config.gradeMinBlow - EPSILON) return GRADE.BAD;
  return GRADE.MISS;
}

/** [a1, a2) 和 [b1, b2) 重疊幾秒 */
function overlap(a1, a2, b1, b2) {
  return Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));
}

/** 一位玩家一個：記每個音的統計、到時間就判定、算 Combo 和次數 */
export class NoteTracker {
  /**
   * @param track 這位玩家的題目曲線（track.js 的 buildTrack），音在 segments[i].notes
   */
  constructor(track, config = CONFIG) {
    this.config = config;
    this.notes = track.segments.flatMap(s => s.notes).sort((a, b) => a.start - b.start);
    this.reset();
  }

  /** 題目一共有幾個音（結算時四種判定的次數加起來會等於它） */
  get noteCount() {
    return this.notes.length;
  }

  /** 開新的一局：清掉所有統計 */
  reset() {
    this.stats = this.notes.map(() => ({ litSeconds: 0, errorSum: 0, blowSeconds: 0, graded: false }));
    this.next = 0;  // 下一個還沒判定的音
    this.combo = 0;
    this.maxCombo = 0;
    this.counts = { perfect: 0, good: 0, bad: 0, miss: 0 };
  }

  /**
   * 每一幀呼叫一次。
   * @param from    這一幀從哪個時間開始（Player 已經用 maxDt 夾過）
   * @param to      這一幀的歌曲時間
   * @param blowing 這一幀有沒有吹氣（judge.js 的 isBlowing）
   * @param pitch   這一幀玩家的音高
   * @param lit     judgeFrame 給的亮的部分 [{ from, to, target }]
   * @returns 這一幀剛結束的音的判定 [{ grade, noteIndex, time, combo }]（通常是 0 或 1 個）
   */
  update({ from, to, blowing, pitch, lit }) {
    // 1. 把這一幀加到重疊的音上（只看還沒判定的音）
    for (let i = this.next; i < this.notes.length; i++) {
      const note = this.notes[i];
      if (note.start >= to) break;  // 後面的音都還沒開始
      const s = this.stats[i];
      if (blowing) s.blowSeconds += overlap(from, to, note.start, note.end);
      for (const part of lit) {
        const seconds = overlap(part.from, part.to, note.start, note.end);
        s.litSeconds += seconds;
        s.errorSum += seconds * Math.abs(pitch - part.target);
      }
    }

    // 2. 已經結束的音依序判定（一幀可能結束不只一個，例如切換分頁回來）
    const events = [];
    while (this.next < this.notes.length && this.notes[this.next].end <= to) {
      const i = this.next++;
      const note = this.notes[i];
      const grade = gradeNote({ duration: note.end - note.start, ...this.stats[i] }, this.config);
      this.stats[i].graded = true;
      this.counts[grade]++;
      this.combo = grade === GRADE.PERFECT || grade === GRADE.GOOD ? this.combo + 1 : 0;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      events.push({ grade, noteIndex: i, time: to, combo: this.combo });
    }
    return events;
  }
}
