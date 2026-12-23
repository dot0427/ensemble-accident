// 手勢的計算：把 MediaPipe 偵測到的手，換成每位玩家的音高。
//
// 這個檔案只做數學，不碰攝影機、MediaPipe 或畫面，所以可以在 Node 裡自動測試（tests/gesture.test.js）。
// 開攝影機、跑偵測迴圈的部分在 handTracker.js。
//
// 座標：MediaPipe 的 landmark 是 0–1 的正規化座標，x 向右、y 向下，以「原始、沒翻轉」的攝影機畫面為準。
// 一隻手有 21 個點，這裡用到的：0 手腕、4 拇指尖、8 食指尖、9 中指根部。

const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_TIP = 8;
const MIDDLE_BASE = 9;

/**
 * 左右翻轉（像照鏡子）。
 * 玩家面對鏡頭，原始畫面是左右相反的：站在左邊的 1P 會出現在原始畫面的右半邊。
 * 翻轉之後，畫面左邊就是站在左邊的人，分區和預覽才會符合直覺。
 */
export function mirrorX(x) {
  return 1 - x;
}

/** 手的位置 ＝ 拇指尖和食指尖的中點（捏住時就是捏著的那一點），x 已翻轉 */
export function handPoint(landmarks) {
  const a = landmarks[THUMB_TIP];
  const b = landmarks[INDEX_TIP];
  return { x: mirrorX((a.x + b.x) / 2), y: (a.y + b.y) / 2 };
}

/**
 * 兩個 landmark 的距離（換成「像素比例」後再算）。
 * 正規化座標的 x 是「畫面寬的幾分之幾」、y 是「畫面高的幾分之幾」，
 * 16:9 的畫面上兩者的 1 單位長度不一樣，所以 x 要先乘上 aspect（寬 ÷ 高），距離才準。
 */
function distance(p, q, aspect) {
  return Math.hypot((p.x - q.x) * aspect, p.y - q.y);
}

/**
 * 捏合比例 ＝ 拇指尖到食指尖的距離 ÷ 手掌大小（手腕到中指根部）。
 * 用比例而不是直接用距離：站得離鏡頭遠，手變小、指尖距離也變小，比例不變。
 * @param aspect 影像寬 ÷ 高，例如 640×480 是 4/3
 */
export function pinchRatio(landmarks, aspect) {
  const palm = distance(landmarks[WRIST], landmarks[MIDDLE_BASE], aspect);
  if (palm === 0) return Infinity; // 不正常的資料：當成沒捏
  return distance(landmarks[THUMB_TIP], landmarks[INDEX_TIP], aspect) / palm;
}

/**
 * 判斷有沒有捏住（遲滯：兩個門檻）。
 * 比例 < gesturePinchOn 才變成捏住，> gesturePinchOff 才變回放開，中間維持原狀。
 * 只用一個門檻的話，手指剛好在門檻附近時會一直「捏住、放開、捏住」閃爍。
 */
export function updatePinch(wasPinching, ratio, config) {
  if (wasPinching) return ratio <= config.gesturePinchOff;
  return ratio < config.gesturePinchOn;
}

/**
 * 手的高度 → 音高（0–1）。手越高（y 越小）音越高。
 * gestureRangeTop 對應最高音 1，gestureRangeBottom 對應最低音 0，超出範圍就停在 0 或 1。
 */
export function pitchFromY(y, config) {
  const pitch = (config.gestureRangeBottom - y) / (config.gestureRangeBottom - config.gestureRangeTop);
  return Math.min(1, Math.max(0, pitch));
}

/**
 * 決定哪隻手屬於哪位玩家。
 * @param hands       這一刻偵測到的所有手：[{ x, y, ratio }]（x 已翻轉）
 * @param wasPinching 兩位玩家上一刻是不是在捏：[1P, 2P]
 * @returns [1P 的手或 null, 2P 的手或 null]（回傳的是 hands 裡的同一個物件）
 *
 * 規則（不使用 MediaPipe 的左右手標籤）：
 *   1. 依位置分區：x < gestureBoundary 是 1P，其他是 2P
 *   2. 同一區有好幾隻手（例如左手也入鏡）時，優先選正在捏的那隻
 *   3. 都在捏或都沒捏，選位置最高的（y 最小），因為比手勢的右手通常舉得比較高
 */
export function assignHands(hands, wasPinching, config) {
  return [0, 1].map(player => {
    const inZone = hands.filter(h => (h.x < config.gestureBoundary ? 0 : 1) === player);
    let best = null;
    let bestPinching = false;
    for (const h of inZone) {
      const pinching = updatePinch(wasPinching[player], h.ratio, config);
      const better = best === null
        || (pinching && !bestPinching)
        || (pinching === bestPinching && h.y < best.y);
      if (better) {
        best = h;
        bestPinching = pinching;
      }
    }
    return best;
  });
}

// ---------- 平滑：One Euro filter ----------

/**
 * One Euro filter：專門給「手勢、滑鼠」這類輸入用的平滑方法（Casiez 等人，2012）。
 *
 * 直覺：一般的平滑（例如移動平均）只有一個強度——調強了不抖但會「黏」（延遲大），調弱了跟得上但會抖。
 * One Euro 會看手移動得多快來自動調整：
 *   手慢或靜止 → 強力平滑（截止頻率低），小點不會抖
 *   手快速移動 → 幾乎不平滑（截止頻率高），小點跟得上，不會延遲
 *
 * 計算（每次收到新值 x，距離上次 dt 秒）：
 *   alpha(cutoff) = 1 / (1 + τ/dt)，τ = 1 / (2π·cutoff)        ← 低通濾波的「這次要信新值多少」
 *   速度 dx = (x − 上次輸出) / dt，再用 dCutoff 平滑一次得到 dx̂
 *   cutoff = minCutoff + beta·|dx̂|                              ← 越快，截止頻率越高
 *   輸出 x̂ = 上次輸出 + alpha(cutoff)·(x − 上次輸出)
 */
export class OneEuroFilter {
  constructor({ minCutoff, beta, dCutoff }) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.reset();
  }

  /** 清掉記憶：下一個值會原樣輸出（例如剛開始捏住時，不要從舊位置慢慢滑過來） */
  reset() {
    this.x = null;   // 上次的輸出
    this.dx = 0;     // 上次平滑後的速度
    this.t = null;   // 上次的時間（秒）
  }

  /** 低通濾波的權重：cutoff 越高、dt 越大，越相信新值 */
  alpha(cutoff, dt) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  /**
   * @param value    新的值
   * @param tSeconds 這個值的時間（秒）
   * @returns 平滑後的值
   */
  filter(value, tSeconds) {
    if (this.x === null) {
      this.x = value;
      this.t = tSeconds;
      return value;
    }
    const dt = tSeconds - this.t;
    if (dt <= 0) return this.x; // 同一個時間點收到兩次：沿用上次結果，避免除以 0
    this.t = tSeconds;
    const speed = (value - this.x) / dt;
    this.dx += this.alpha(this.dCutoff, dt) * (speed - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += this.alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }
}

// ---------- 每位玩家的手勢輸入 ----------

/**
 * 一位玩家的手勢輸入來源。偵測迴圈（handTracker.js）每偵測一次就呼叫 update()，
 * 遊戲每幀呼叫 read()，拿到的是最新的結果（和鍵盤一樣是輸入層的標準格式）。
 *
 * 狀態（status）：
 *   waiting 還沒偵測過           → pitch 0.5，active false
 *   pinch   有手、捏住            → 音高跟著手的高度（平滑後）
 *   open    有手、放開            → 音高停在放開那一刻，仍然 active（可以吹氣、可以命中）
 *   lost    超過 gestureLostTimeout 秒沒看到手 → active false（判定為沒吹氣，畫面顯示「找不到手」）
 * 找不到手但還沒超過時間時，什麼都維持原樣（MediaPipe 偶爾漏一兩幀不算）。
 */
export class GestureInput {
  /**
   * @param config 設定（CONFIG）
   * @param now    取得目前時間（毫秒）的函式；測試時換成假時鐘
   */
  constructor({ config, now = () => performance.now() } = {}) {
    this.config = config;
    this.now = now;
    this.filterer = new OneEuroFilter(config.gestureFilter);
    this.pitch = 0.5;          // 目前的音高（還沒捏過時在中間）
    this.pinching = false;     // 現在是不是捏住
    this.hand = null;          // 最近一次選中的手（給預覽畫點）
    this.lastSeen = null;      // 最後一次看到手的時間（毫秒）；null ＝ 從沒看過
  }

  /**
   * 偵測迴圈每偵測一次呼叫一次。
   * @param hand 這位玩家這一刻的手 { x, y, ratio }，沒有手時是 null
   * @param tMs  這次偵測的時間（毫秒）
   */
  update(hand, tMs) {
    this.hand = hand;
    if (!hand) {
      // 找不到手太久：放開捏住狀態，手回來重新捏時，平滑會從當下位置重新起算
      if (this.isLost(tMs)) this.pinching = false;
      return;
    }
    this.lastSeen = tMs;
    const wasPinching = this.pinching;
    this.pinching = updatePinch(wasPinching, hand.ratio, this.config);
    if (this.pinching) {
      if (!wasPinching) this.filterer.reset(); // 剛捏住：從手現在的位置開始，不要從舊的停住位置滑過去
      this.pitch = this.filterer.filter(pitchFromY(hand.y, this.config), tMs / 1000);
    }
    // 放開時 pitch 不動，小點停在原地
  }

  /** 距離最後一次看到手，是否已經超過 gestureLostTimeout */
  isLost(tMs) {
    return this.lastSeen !== null && tMs - this.lastSeen > this.config.gestureLostTimeout * 1000;
  }

  /** 給預覽顯示的狀態文字代號 */
  get status() {
    if (this.lastSeen === null) return 'waiting';
    if (this.isLost(this.now())) return 'lost';
    return this.pinching ? 'pinch' : 'open';
  }

  /** 輸入層的標準介面：手勢不負責吹氣，breath 固定 0（由 CombinedInput 從別的來源補上） */
  read() {
    const status = this.status;
    if (status === 'lost') this.pinching = false; // 偵測迴圈停了也要放開（不然手回來時平滑不會重新起算）
    return {
      breath: 0,
      pitch: this.pitch,
      active: status === 'pinch' || status === 'open',
    };
  }
}
