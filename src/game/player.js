// 玩家物件：每位玩家各一個，雙人就是 new 兩個（CLAUDE.md「技術約定」）。
//
// 玩家不知道輸入是鍵盤、麥克風還是手勢，只會呼叫 input.read()；
// 執行中可以用 setInput() 換掉輸入來源。

import { STATE, judgeFrame, addLitInterval, hitRate } from './judge.js';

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
    this.lit = [];            // 每個音符各自的亮區段：lit[音符索引] = [[開始秒, 結束秒], ...]
  }

  /** 執行中換輸入來源（例如手勢偵測不穩時改成鍵盤） */
  setInput(input) {
    this.input = input;
  }

  /** 開新的一局：清掉上一局的亮區段和狀態 */
  reset(noteCount) {
    this.lit = Array.from({ length: noteCount }, () => []);
    this.state = STATE.IDLE;
  }

  /**
   * 每一幀呼叫一次：讀輸入、判定、把命中的時間記到對應的音符上。
   * @param notes 這位玩家的音符（秒為單位）
   * @param tPrev 上一幀的歌曲時間
   * @param t     這一幀的歌曲時間
   */
  update(notes, tPrev, t, config) {
    // 切換分頁回來時，兩幀可能差好幾秒；最多只補算 maxDt，避免一次灌進一大段
    const from = Math.max(tPrev, t - config.maxDt);
    this.last = this.input.read();
    const result = judgeFrame(notes, this.last, from, t, config);
    this.state = result.state;
    for (const { noteIndex, from: a, to: b } of result.lit) {
      this.lit[noteIndex] = addLitInterval(this.lit[noteIndex], a, b);
    }
  }

  /** 命中率（0–1） */
  hitRate(notes) {
    return hitRate(notes, this.lit);
  }
}
