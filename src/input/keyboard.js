// 鍵盤輸入來源：把按鍵換成輸入層的標準格式 { breath, pitch, active }。
//
// 這是現場的備案 2、3 會用到的正式操作方式（見 CLAUDE.md「備案」）：
//   1P：W／S 調音高、空白鍵吹氣
//   2P：↑／↓ 調音高、Enter 吹氣
//
// 音高的移動方式（試玩後決定）：
//   音高永遠停在「格子」上（例如每個半音一格），所以停住時一定是「完全對準」或「差一整格」。
//   點一下 ＝ 立刻跳一格；按住超過 repeatDelay 秒 ＝ 每 repeatInterval 秒自動再跳一格（像電腦打字的連發）。
//
// 遊戲只會呼叫 read()，不知道背後是鍵盤；之後換成麥克風或手勢，只要換一個有 read() 的物件。

import { CONFIG } from '../game/config.js';
import { semitonePitches } from '../game/chart.js';

// 按鍵用 event.code（實體按鍵的位置）判斷，不用 event.key（按出來的字）：
//   - 中文輸入法（例如 Windows 的注音）開著時，字母鍵和空白鍵的 key 會變成 'Process'，code 不受影響
//   - 大寫鎖定、Shift 也不影響 code
// 每個動作可以對應好幾個按鍵（例如主鍵盤和數字鍵盤的 Enter）
export const P1_KEYS = { up: ['KeyW'], down: ['KeyS'], blow: ['Space'] };
export const P2_KEYS = { up: ['ArrowUp'], down: ['ArrowDown'], blow: ['Enter', 'NumpadEnter'] };

/** 找出最接近 value 的格子索引 */
function closestIndex(pitches, value) {
  let best = 0;
  pitches.forEach((p, i) => {
    if (Math.abs(p - value) < Math.abs(pitches[best] - value)) best = i;
  });
  return best;
}

export class KeyboardInput {
  /**
   * @param keys    這位玩家用哪些按鍵 { up, down, blow }，每個是 event.code 的陣列，例如 P1_KEYS
   * @param target  監聽按鍵的對象，瀏覽器裡是 window（測試時換成假的）
   * @param now     取得目前時間（毫秒）的函式，瀏覽器裡用 performance.now（測試時換成假時鐘）
   * @param pitches 音高可以停的格子（由低到高的 pitch 陣列），預設每個半音一格
   * @param repeatDelay    按住多久（秒）開始連發
   * @param repeatInterval 連發時每幾秒跳一格
   */
  constructor(keys, {
    target = window,
    now = () => performance.now(),
    pitches = semitonePitches(),
    repeatDelay = CONFIG.keyboardRepeatDelay,
    repeatInterval = CONFIG.keyboardRepeatInterval,
  } = {}) {
    this.keys = keys;
    this.now = now;
    this.pitches = pitches;
    this.repeatDelay = repeatDelay * 1000;       // 內部用毫秒
    this.repeatInterval = repeatInterval * 1000;

    this.held = { up: false, down: false, blow: false }; // 目前按住哪些鍵
    this.index = closestIndex(pitches, 0.5);    // 目前停在第幾格：從最接近中間的格子開始
    this.nextRepeat = Infinity;                 // 下一次連發的時間（毫秒）；沒按住時是無限大

    target.addEventListener('keydown', e => this.onKey(e, true));
    target.addEventListener('keyup', e => this.onKey(e, false));
    // 視窗失去焦點（例如 alt-tab）時收不到 keyup，按鍵會一直卡住，所以全部視為放開
    target.addEventListener('blur', () => {
      this.catchUp();
      this.held = { up: false, down: false, blow: false };
      this.nextRepeat = Infinity;
    });
  }

  /** 這個實體按鍵（event.code）是這位玩家的哪個動作？回傳 'up'／'down'／'blow'，不是的話回傳 null */
  actionOf(code) {
    for (const action of ['up', 'down', 'blow']) {
      if (this.keys[action].includes(code)) return action;
    }
    return null;
  }

  /** 目前按住的方向：1 往上、-1 往下、0 不動（上下同時按也是 0） */
  direction() {
    return (this.held.up ? 1 : 0) - (this.held.down ? 1 : 0);
  }

  /** 往 direction 的方向移動一格，到頂或到底就停住 */
  step(direction) {
    this.index = Math.min(this.pitches.length - 1, Math.max(0, this.index + direction));
  }

  onKey(event, pressed) {
    const action = this.actionOf(event.code);
    if (!action) return;
    // 擋掉瀏覽器預設行為：空白鍵、方向鍵會捲動網頁，Enter 會按到正在焦點上的按鈕
    event.preventDefault();
    // 狀態改變之前，先把「到現在為止該發生的連發」補完
    this.catchUp();

    const before = this.direction();
    this.held[action] = pressed;
    const after = this.direction();
    // 方向沒變（例如作業系統的自動重複 keydown）→ 什麼都不做，不會多跳格子
    if (after === before) return;
    if (after === 0) {
      this.nextRepeat = Infinity;   // 放開了（或上下同時按）→ 停止連發
    } else {
      this.step(after);             // 開始按某個方向 → 立刻跳一格
      this.nextRepeat = this.now() + this.repeatDelay;
    }
  }

  /**
   * 補完到現在為止該發生的連發。
   * 用「預定時間」一格一格補，而不是「每次 read 跳一格」，
   * 所以不管一秒呼叫 read() 幾次，按住同樣久就跳同樣多格（不受畫面更新率影響）。
   */
  catchUp() {
    const t = this.now();
    const direction = this.direction();
    while (direction !== 0 && this.nextRepeat <= t) {
      this.step(direction);
      this.nextRepeat += this.repeatInterval;
    }
  }

  /** 輸入層的標準介面：回傳這一刻的 { breath: 0–100, pitch: 0–1, active } */
  read() {
    this.catchUp();
    return {
      breath: this.held.blow ? CONFIG.keyboardBreath : 0,
      pitch: this.pitches[this.index],
      active: true, // 鍵盤永遠有效（手勢版找不到手時才會是 false）
    };
  }
}
