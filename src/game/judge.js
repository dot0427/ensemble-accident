// 判定：決定玩家這一幀是「命中／吹錯時機／漏吹／待機」，以及哪些音符的哪一段要變亮。
//
// 這個檔案只做計算，不碰鍵盤、麥克風、畫面，所以可以用 node --test 自動測試。
// 規則來源：CLAUDE.md「核心規則」＋設計文件 docs/superpowers/specs/2026-12-10-core-gameplay-design.md
//
// 名詞：
//   notes  ＝ 以秒為單位的音符陣列 [{ start, end, pitch }]（見 chart.js 的 buildTimedNotes）
//   input  ＝ 輸入層給的 { breath: 0–100, pitch: 0–1, active: boolean }
//   t      ＝ 歌曲時間（秒）

export const STATE = {
  IDLE: 'idle',                 // 待機：沒有音符通過偵測條，也沒吹氣
  HIT: 'hit',                   // 命中：有吹氣，而且音高點壓在音符上
  WRONG_TIMING: 'wrongTiming',  // 吹錯時機：有吹氣，但沒有對準（沒有音符，或音高偏掉）
  MISS: 'miss',                 // 漏吹：有音符正通過偵測條，但沒吹氣（不管音高）
};

/** 找出時間 t 正在通過偵測條的音符（start ≤ t < end），回傳索引；沒有回傳 -1 */
export function findCurrentNote(notes, t) {
  // 一首歌只有幾十個音符，逐一檢查就夠快了
  return notes.findIndex(n => n.start <= t && t < n.end);
}

/** 有沒有吹氣：輸入有效（例如手勢版有找到手），而且吹氣值達到門檻 */
export function isBlowing(input, config) {
  return input.active && input.breath >= config.breathThreshold;
}

/** 音高有沒有對準這個音符（在容許誤差內） */
export function isOnPitch(input, note, config) {
  return Math.abs(input.pitch - note.pitch) <= config.pitchTolerance;
}

/**
 * 判斷狀態。
 * @param note 時間 t 的當前音符，沒有就傳 null
 */
export function classify(input, note, config) {
  const blowing = isBlowing(input, config);
  if (blowing) {
    return note && isOnPitch(input, note, config) ? STATE.HIT : STATE.WRONG_TIMING;
  }
  return note ? STATE.MISS : STATE.IDLE;
}

/**
 * 判定一幀：從上一幀的時間 tPrev 到這一幀的時間 t。
 *
 * 為什麼要看「一整段」而不是只看 t 這一刻：
 * 如果只看 t，每一幀記一段 dt，那跨過音符結尾的最後一幀就會整段漏掉，
 * 而 60 Hz 的一幀比 144 Hz 長，漏掉得比較多，分數就會跟螢幕更新率有關。
 * 所以這裡把這一幀的輸入當作在 [tPrev, t) 整段都成立，
 * 再只算「落在音符範圍內」的部分。
 *
 * @returns {{ state: string, lit: Array<{ noteIndex: number, from: number, to: number }> }}
 */
export function judgeFrame(notes, input, tPrev, t, config) {
  const current = findCurrentNote(notes, t);
  const state = classify(input, current >= 0 ? notes[current] : null, config);

  const lit = [];
  if (isBlowing(input, config)) {
    notes.forEach((note, i) => {
      const from = Math.max(tPrev, note.start);
      const to = Math.min(t, note.end);
      // from < to 代表這個音符和 [tPrev, t) 有重疊
      if (from < to && isOnPitch(input, note, config)) {
        lit.push({ noteIndex: i, from, to });
      }
    });
  }
  return { state, lit };
}

/**
 * 把一段亮的時間 [from, to] 加進某個音符的亮區段清單。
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
 * 命中率 ＝ 所有音符亮的總秒數 ÷ 所有音符的總秒數（0–1）。
 * 捲動速度固定，所以秒數的比例就等於畫面上長度的比例。
 * @param litByNote 每個音符各自的亮區段清單，順序和 notes 一樣
 */
export function hitRate(notes, litByNote) {
  const total = notes.reduce((sum, n) => sum + (n.end - n.start), 0);
  if (total === 0) return 0;
  const lit = litByNote.reduce(
    (sum, intervals) => sum + intervals.reduce((s, [a, b]) => s + (b - a), 0),
    0,
  );
  return lit / total;
}
