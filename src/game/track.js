// 題目曲線：把一個聲部的音符接成連續的曲線（美術規格書的「淺灰旋律題目」）。
//
// 設計見 docs/superpowers/specs/2026-12-27-visual-skeleton-design.md「曲線」
//
// 名詞：
//   片段（segment）＝ 一段連續、不斷開的曲線。兩個音的空隙不超過 chartRestGap 秒就接在同一個片段，
//                    超過就是休止，曲線斷開，換下一個片段
//   滑音 ＝ 同一個片段裡，前一個音的結尾到下一個音的開頭那段空隙，高度從前一個音平滑地滑到下一個音
//
// 曲線只依時間決定高度，畫面（render.js）和判定（judge.js）都呼叫 sampleTrack，
// 所以畫面上看到的曲線，一定就是判定用的曲線。
// 這個檔案只做計算，不碰畫面，可以用 node --test 自動測試。

import { CONFIG } from './config.js';

// 浮點數誤差容許值：1.3 − 1 會算成 0.30000000000000004，不能因此把剛好 0.3 秒的空隙當成休止
const EPSILON = 1e-9;

/**
 * 把音符接成曲線。
 * @param timedNotes 秒為單位、依開始時間排序的音符 [{ start, end, pitch }]（chart.js 的 buildTimedNotes）
 * @returns {{ segments: Array<{ start: number, end: number, notes: Array<{ start, end, pitch }> }> }}
 */
export function buildTrack(timedNotes, config = CONFIG) {
  const segments = [];
  let current = null;
  for (const note of timedNotes) {
    const n = { start: note.start, end: note.end, pitch: note.pitch };
    if (current && n.start - current.end <= config.chartRestGap + EPSILON) {
      // 空隙夠小：接在目前的片段後面（中間那段空隙變成滑音）
      current.notes.push(n);
      current.end = n.end;
    } else {
      // 第一個音，或空隙太大（休止）：開一個新片段
      current = { start: n.start, end: n.end, notes: [n] };
      segments.push(current);
    }
  }
  return { segments };
}

/**
 * 曲線在時間 t 的高度（pitch 0–1）。休止中、第一個音之前、最後一個音之後回傳 null。
 * 片段的範圍是 start ≤ t < end（結尾那一刻不算）。
 */
export function sampleTrack(track, t) {
  const segment = track.segments.find(s => s.start <= t && t < s.end);
  if (!segment) return null;

  const notes = segment.notes;
  for (let i = 0; i < notes.length; i++) {
    const a = notes[i];
    if (t < a.end) return a.pitch;   // 落在這個音上（前面的音和滑音已經檢查過了）
    const b = notes[i + 1];
    if (b && t < b.start) {
      // 落在 a 和 b 之間的滑音區
      // u：在滑音區裡走了幾成（0 → 1）；smoothstep 讓起點、終點的斜率都是 0，曲線是平滑的 S 形
      const u = (t - a.end) / (b.start - a.end);
      return a.pitch + (b.pitch - a.pitch) * (3 * u * u - 2 * u * u * u);
    }
  }
  return null; // 不會走到這裡：t < segment.end 一定落在某個音或滑音裡
}

/** 曲線總長（秒）＝ 最後一個片段的結尾；沒有片段是 0 */
export function trackDuration(track) {
  const last = track.segments[track.segments.length - 1];
  return last ? last.end : 0;
}
