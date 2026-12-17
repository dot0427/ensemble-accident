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
