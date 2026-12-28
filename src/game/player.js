// 玩家物件：每位玩家各一個，雙人就是 new 兩個（CLAUDE.md「技術約定」）。
//
// 玩家不知道輸入是鍵盤、麥克風還是手勢，只會呼叫 input.read()；
// 執行中可以用 setInput() 換掉輸入來源。
// 每個音的判定（PERFECT／GOOD…、Combo）交給 grade.js 的 NoteTracker，這裡每幀把判定結果餵給它。

import { CONFIG } from './config.js';
import { STATE, judgeFrame, addLitInterval, hitRate, isBlowing } from './judge.js';
import { NoteTracker } from './grade.js';

export class Player {
  /**
   * @param index 0 是 1P，1 是 2P
   * @param input 輸入來源：任何有 read() 方法、回傳 { breath, pitch, active } 的物件
   */
  constructor(index, input) {
    this.index = index;
    this.input = input;
    this.last = { breath: 0, pitch: 0.5, active: true }; // 最近一次讀到的輸入，畫面會用到
    this.state = STATE.IDLE;  // 目前的判定狀態
    this.lit = [];            // 曲線每個片段各自的亮區段：lit[片段索引] = [[開始秒, 結束秒], ...]
    this.notes = null;        // 每個音的判定（NoteTracker），reset 時建立
    this.lastGrade = null;    // 最近一次判定 { grade, noteIndex, time, combo }，畫面的角落用
  }

  /** 執行中換輸入來源（例如手勢偵測不穩時改成鍵盤） */
  setInput(input) {
    this.input = input;
  }

  /** 開新的一局：清掉上一局的亮區段、狀態和判定。track ＝ 這位玩家的題目曲線 */
  reset(track, config = CONFIG) {
    this.lit = Array.from({ length: track.segments.length }, () => []);
    this.state = STATE.IDLE;
    this.notes = new NoteTracker(track, config);
    this.lastGrade = null;
  }

  /** 目前的 Combo、最高 Combo、四種判定各幾個（NoteTracker 記的） */
  get combo() { return this.notes ? this.notes.combo : 0; }
  get maxCombo() { return this.notes ? this.notes.maxCombo : 0; }
  get counts() { return this.notes ? this.notes.counts : { perfect: 0, good: 0, bad: 0, miss: 0 }; }

  /**
   * 每一幀呼叫一次：讀輸入、判定、把命中的時間記到對應的片段上。
   * @param track 這位玩家的題目曲線（見 track.js）
   * @param tPrev 上一幀的歌曲時間
   * @param t     這一幀的歌曲時間
   */
  update(track, tPrev, t, config) {
    // 切換分頁回來時，兩幀可能差好幾秒；最多只補算 maxDt，避免一次灌進一大段
    const from = Math.max(tPrev, t - config.maxDt);
    this.last = this.input.read();
    const result = judgeFrame(track, this.last, from, t, config);
    this.state = result.state;
    for (const { segmentIndex, from: a, to: b } of result.lit) {
      this.lit[segmentIndex] = addLitInterval(this.lit[segmentIndex], a, b);
    }
    // 每個音的判定：音剛結束的那一幀會產生判定事件（一幀可能不只一個，畫面只顯示最後一個）
    const events = this.notes.update({
      from, to: t, blowing: isBlowing(this.last, config), pitch: this.last.pitch, lit: result.lit,
    });
    if (events.length > 0) this.lastGrade = events[events.length - 1];
  }

  /** 命中率（0–1） */
  hitRate(track) {
    return hitRate(track, this.lit);
  }
}
