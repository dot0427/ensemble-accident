// 判定回饋的畫面：上方兩角的表情、判定字、Combo、命中率。
// 設計見 docs/superpowers/specs/2026-12-28-feedback-design.md「畫面」
//
// 判定本身在 src/game/grade.js 算好了，這裡只決定「怎麼呈現」：
//   FaceState：表情什麼時候換（至少停一下，避免快速閃爍）

import { CONFIG } from '../game/config.js';
import { GRADE } from '../game/grade.js';

/** 表情：對應表情圖由上到下的四格（一般、開心、驚訝、♪） */
export const FACE = {
  NORMAL: 'normal',
  HAPPY: 'happy',
  SURPRISED: 'surprised',
  NOTE: 'note',
};

/** 判定 → 表情（MISS 用一般臉，不誇張，避免一直嚇一跳） */
export const FACE_FOR_GRADE = {
  [GRADE.PERFECT]: FACE.HAPPY,
  [GRADE.GOOD]: FACE.NOTE,
  [GRADE.BAD]: FACE.SURPRISED,
  [GRADE.MISS]: FACE.NORMAL,
};

/**
 * 一位玩家的表情狀態。規則：
 *   - 想要的臉：還沒有判定、或最後一個判定已經過了 faceIdleAfter 秒 → 一般臉；否則照最近一次判定
 *   - 換了表情之後至少停 faceMinHold 秒才可以再換；這段時間內來的判定，時間到再換成最新的那個
 * 句子之間不會回到一般臉（同一句每 0.83 秒就有判定，換句時也只隔 1.5 秒，faceIdleAfter 是 2.5 秒）。
 */
export class FaceState {
  constructor(config = CONFIG) {
    this.config = config;
    this.reset();
  }

  /** 開新的一局：一般臉，而且下一個判定可以馬上換 */
  reset() {
    this.face = FACE.NORMAL;
    this.changedAt = -Infinity;  // 上次換臉的時間
  }

  /**
   * 每一幀呼叫一次，回傳這一幀要畫的臉。
   * @param lastGrade 玩家最近一次判定（player.lastGrade），沒有就是 null
   * @param t         歌曲時間（秒）
   */
  update(lastGrade, t) {
    const idle = !lastGrade || t - lastGrade.time >= this.config.faceIdleAfter;
    const wanted = idle ? FACE.NORMAL : FACE_FOR_GRADE[lastGrade.grade];
    if (wanted !== this.face && t - this.changedAt >= this.config.faceMinHold) {
      this.face = wanted;
      this.changedAt = t;
    }
    return this.face;
  }
}
