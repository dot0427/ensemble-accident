// 判定：決定玩家這一幀是「命中／吹錯時機／漏吹／待機」，以及曲線的哪些片段的哪一段要變亮。
//
// 這個檔案只做計算，不碰鍵盤、麥克風、畫面，所以可以用 node --test 自動測試。
// 規則來源：CLAUDE.md「核心規則」＋設計文件 docs/superpowers/specs/2026-12-27-visual-skeleton-design.md「判定」
//
// 名詞：
//   track   ＝ 題目曲線 { segments: [{ start, end, notes }] }（見 track.js 的 buildTrack）
//   segment ＝ 曲線裡一段連續、不斷開的片段；休止的地方斷開
//   target  ＝ 曲線在某個時間的高度（pitch 0–1），休止中是 null（見 track.js 的 sampleTrack）
//   input   ＝ 輸入層給的 { breath: 0–100, pitch: 0–1, active: boolean }
//   t       ＝ 歌曲時間（秒）

import { sampleTrack } from './track.js';

export const STATE = {
  IDLE: 'idle',                 // 待機：沒有音符通過偵測條，也沒吹氣
  HIT: 'hit',                   // 命中：有吹氣，而且音高點壓在音符上
  WRONG_TIMING: 'wrongTiming',  // 吹錯時機：有吹氣，但沒有對準（沒有音符，或音高偏掉）
  MISS: 'miss',                 // 漏吹：有音符正通過偵測條，但沒吹氣（不管音高）
};

/** 有沒有吹氣：輸入有效（例如手勢版有找到手），而且吹氣值達到門檻 */
export function isBlowing(input, config) {
  return input.active && input.breath >= config.breathThreshold;
}

/** 音高有沒有對準曲線的高度 target（在容許誤差內）；target 是 null（休止中）就是沒對準 */
export function isOnPitch(input, target, config) {
  return target !== null && Math.abs(input.pitch - target) <= config.pitchTolerance;
}

/**
 * 判斷狀態。
 * @param target 時間 t 的曲線高度，休止中傳 null
 */
export function classify(input, target, config) {
  if (isBlowing(input, config)) {
    return isOnPitch(input, target, config) ? STATE.HIT : STATE.WRONG_TIMING;
  }
  return target !== null ? STATE.MISS : STATE.IDLE;
}

/**
 * 判定一幀：從上一幀的時間 tPrev 到這一幀的時間 t。
 *
 * 為什麼要看「一整段」而不是只看 t 這一刻：
 * 如果只看 t，每一幀記一段 dt，那跨過片段結尾的最後一幀就會整段漏掉，
 * 而 60 Hz 的一幀比 144 Hz 長，漏掉得比較多，分數就會跟螢幕更新率有關。
 * 所以這裡把這一幀的輸入當作在 [tPrev, t) 整段都成立，再只算「落在片段範圍內」的部分。
 *
 * 對不對準看「這個片段在這一幀裡的最後一刻」的高度：通常就是 t；
 * 但 t 已經走進休止時（sampleTrack 是 null），改看片段結尾的高度，
 * 不然片段最後那一小段會因為 t 已經在休止而整段不算。
 * 一幀很短（60 Hz 是 16 ms），所以不在 [tPrev, t) 中間重新取樣。
 *
 * lit 的每一筆也帶著判定時取樣的曲線高度 target，grade.js 用它算「吹得多準」（誤差）。
 *
 * @returns {{ state: string, lit: Array<{ segmentIndex: number, from: number, to: number, target: number }> }}
 */
export function judgeFrame(track, input, tPrev, t, config) {
  const state = classify(input, sampleTrack(track, t), config);

  const lit = [];
  if (isBlowing(input, config)) {
    track.segments.forEach((seg, i) => {
      const from = Math.max(tPrev, seg.start);
      const to = Math.min(t, seg.end);
      if (from >= to) return; // 這個片段和 [tPrev, t) 沒有重疊
      // 片段的範圍不含 end，所以取樣時間最晚是 end 前一點點
      const target = sampleTrack(track, Math.min(t, seg.end - 1e-9));
      if (isOnPitch(input, target, config)) lit.push({ segmentIndex: i, from, to, target });
    });
  }
  return { state, lit };
}

/**
 * 把一段亮的時間 [from, to] 加進某個片段的亮區段清單。
 * 和最後一段相接或重疊就合併成一段，否則另外加一段。
 * 回傳新的陣列，不修改原本的。
 * @param {Array<[number, number]>} intervals 依時間排序的區段
 */
export function addLitInterval(intervals, from, to) {
  const result = intervals.map(([a, b]) => [a, b]);
  const last = result[result.length - 1];
  // 1e-9：浮點數誤差容許值，避免 1.1 和 1.0999999999 被當成沒相接
  if (last && from <= last[1] + 1e-9) {
    last[1] = Math.max(last[1], to);
  } else {
    result.push([from, to]);
  }
  return result;
}

/**
 * 命中率 ＝ 所有片段亮的總秒數 ÷ 所有片段的總秒數（0–1）。
 * 片段包含音和音之間的滑音區（滑音也要判定），不包含休止。
 * 捲動速度固定，所以秒數的比例就等於畫面上長度的比例。
 * @param litBySegment 每個片段各自的亮區段清單，順序和 track.segments 一樣
 */
export function hitRate(track, litBySegment) {
  const total = track.segments.reduce((sum, s) => sum + (s.end - s.start), 0);
  if (total === 0) return 0;
  const lit = litBySegment.reduce(
    (sum, intervals) => sum + intervals.reduce((s, [a, b]) => s + (b - a), 0),
    0,
  );
  return lit / total;
}
