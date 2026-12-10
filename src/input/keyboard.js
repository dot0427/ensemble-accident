// 鍵盤輸入來源：把按鍵換成輸入層的標準格式 { breath, pitch, active }。
//
// 這是現場的備案 2、3 會用到的正式操作方式（見 CLAUDE.md「備案」）：
//   1P：W／S 調音高、空白鍵吹氣
//   2P：↑／↓ 調音高、Enter 吹氣
//
// 遊戲只會呼叫 read()，不知道背後是鍵盤；之後換成麥克風或手勢，只要換一個有 read() 的物件。

import { CONFIG } from '../game/config.js';

export const P1_KEYS = { up: 'w', down: 's', blow: ' ' };
export const P2_KEYS = { up: 'ArrowUp', down: 'ArrowDown', blow: 'Enter' };

/**
 * 按住 上／下 h 秒，音高總共移動多少（從按下那一刻算起）。
 *
 * 速度會「按越久越快」：剛按下是 minSpeed，accelTime 秒內線性加速到 maxSpeed，之後維持 maxSpeed。
 * 這樣輕點可以微調，按住不放又來得及大跳音（例如 C → G 約 0.28 秒）。
 *
 * 移動距離 ＝ 速度對時間的面積：
 *   加速期間（h ≤ accelTime）：梯形面積 minSpeed·h ＋ (maxSpeed − minSpeed)·h² ÷ (2·accelTime)
 *   加速完成後：加速期間的面積 ＋ maxSpeed ×（多出來的時間）
 * 用面積公式而不是「每幀加一點」，結果才不會受畫面更新率影響。
 */
export function pitchTravel(h, minSpeed, maxSpeed, accelTime) {
  if (h <= accelTime) {
    return minSpeed * h + (maxSpeed - minSpeed) * h * h / (2 * accelTime);
  }
  return pitchTravel(accelTime, minSpeed, maxSpeed, accelTime) + maxSpeed * (h - accelTime);
}

/** 單一字母不分大小寫（開著大寫鎖定時 W 也要有效），其他按鍵名稱照原樣 */
function normalize(key) {
  return key.length === 1 ? key.toLowerCase() : key;
}

export class KeyboardInput {
  /**
   * @param keys   這位玩家用哪些按鍵 { up, down, blow }，例如 P1_KEYS
   * @param target 監聽按鍵的對象，瀏覽器裡是 window（測試時換成假的）
   * @param now    取得目前時間（毫秒）的函式，瀏覽器裡用 performance.now（測試時換成假時鐘）
   * @param minSpeed  剛按下 上／下 時，音高每秒移動多少
   * @param maxSpeed  按住夠久之後的最高速度
   * @param accelTime 從 minSpeed 加速到 maxSpeed 要幾秒
   */
  constructor(keys, {
    target = window,
    now = () => performance.now(),
    minSpeed = CONFIG.keyboardPitchSpeedMin,
    maxSpeed = CONFIG.keyboardPitchSpeedMax,
    accelTime = CONFIG.keyboardPitchAccelTime,
  } = {}) {
    this.keys = { up: normalize(keys.up), down: normalize(keys.down), blow: normalize(keys.blow) };
    this.now = now;
    this.speed = { minSpeed, maxSpeed, accelTime };

    this.held = { up: false, down: false, blow: false }; // 目前按住哪些鍵
    this.pitch = 0.5;          // 從中間開始
    this.lastTime = now();     // 上一次把音高推進到哪個時間點
    this.holdStart = now();    // 目前這個方向是從什麼時候開始按住的（用來算加速）

    target.addEventListener('keydown', e => this.onKey(e, true));
    target.addEventListener('keyup', e => this.onKey(e, false));
    // 視窗失去焦點（例如 alt-tab）時收不到 keyup，按鍵會一直卡住，所以全部視為放開
    target.addEventListener('blur', () => {
      this.advance();
      this.held = { up: false, down: false, blow: false };
      this.holdStart = this.now();
    });
  }

  /** 這個按鍵是這位玩家的哪個動作？回傳 'up'／'down'／'blow'，不是的話回傳 null */
  actionOf(key) {
    const k = normalize(key);
    for (const action of ['up', 'down', 'blow']) {
      if (this.keys[action] === k) return action;
    }
    return null;
  }

  onKey(event, pressed) {
    const action = this.actionOf(event.key);
    if (!action) return;
    // 擋掉瀏覽器預設行為：空白鍵、方向鍵會捲動網頁，Enter 會按到正在焦點上的按鈕
    event.preventDefault();
    // 按鍵狀態改變之前，先用「舊的」狀態把音高推進到現在，這樣中途按下或放開都算得準
    this.advance();
    // 作業系統的自動重複會一直送 keydown，這裡只是把同一個狀態再設一次，不會讓速度變快
    const before = this.direction();
    this.held[action] = pressed;
    // 方向改變了（開始按、放開、換方向）→ 加速從頭算；方向沒變（例如自動重複）→ 繼續加速
    if (this.direction() !== before) this.holdStart = this.now();
  }

  /** 目前按住的方向：1 往上、-1 往下、0 不動（上下同時按也是 0） */
  direction() {
    return (this.held.up ? 1 : 0) - (this.held.down ? 1 : 0);
  }

  /** 依照從上次到現在經過的時間，以及按住的方向，移動音高 */
  advance() {
    const t = this.now();
    const direction = this.direction();
    if (direction !== 0) {
      // 這段時間對應到「按住了第 h0 秒到第 h1 秒」，移動距離是兩者的 pitchTravel 相減
      const { minSpeed, maxSpeed, accelTime } = this.speed;
      const h0 = (this.lastTime - this.holdStart) / 1000;
      const h1 = (t - this.holdStart) / 1000;
      const distance = pitchTravel(h1, minSpeed, maxSpeed, accelTime) - pitchTravel(h0, minSpeed, maxSpeed, accelTime);
      this.pitch = Math.min(1, Math.max(0, this.pitch + direction * distance));
    }
    this.lastTime = t;
  }

  /** 輸入層的標準介面：回傳這一刻的 { breath: 0–100, pitch: 0–1, active } */
  read() {
    this.advance();
    return {
      breath: this.held.blow ? 100 : 0,
      pitch: this.pitch,
      active: true, // 鍵盤永遠有效（手勢版找不到手時才會是 false）
    };
  }
}
