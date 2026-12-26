// 版面：16:9 舞台的大小和位置。這個檔案只做計算，不碰畫面，可以用 node --test 自動測試。
// 設計見 docs/superpowers/specs/2026-12-27-visual-skeleton-design.md「版面與舞台」

/**
 * 在視窗裡放得下的最大 16:9 長方形，置中。多出來的地方（上下或左右）由 main.js 留白，不拉伸畫面。
 * @returns {{ x: number, y: number, width: number, height: number }} 單位是 CSS 像素
 */
export function fitStage(windowWidth, windowHeight) {
  const width = Math.min(windowWidth, windowHeight * 16 / 9);
  const height = width * 9 / 16;
  return { x: (windowWidth - width) / 2, y: (windowHeight - height) / 2, width, height };
}

/**
 * 人物圖要畫在哪裡：兩人畫成一樣高，水平位置讓「樂器出口」落在偵測條外側 characterGap 的地方
 * （1P 的偵測條在左半，往左站；2P 在右半，往右站），身體才不會擋到偵測條附近。
 * @param character  { imageWidth, imageHeight, outlet: { x, y }（原圖像素、翻轉前）, mirror: 要不要左右翻轉 }
 * @param barRatio   偵測條位置（舞台寬的比例，config.barX[i]）
 * @param view       舞台大小 { width, height }
 * @param config     用到 characterHeight、characterFootY（舞台高的比例）、characterGap（舞台寬的比例）
 * @returns {{ x, y, width, height, outletX, outletY }} 圖的左上角和大小（已縮放），以及出口在舞台上的位置
 */
export function placeCharacter({ imageWidth, imageHeight, outlet, mirror }, barRatio, view, config) {
  const height = config.characterHeight * view.height;
  const scale = height / imageHeight;
  const width = imageWidth * scale;
  // 出口離圖片左邊多遠（縮放後）；翻轉時圖片左右顛倒，出口也跟著換到另一邊
  const outletFromLeft = (mirror ? imageWidth - outlet.x : outlet.x) * scale;
  const outward = barRatio < 0.5 ? -1 : 1; // 往外 ＝ 離中央遠的方向
  const outletX = (barRatio + outward * config.characterGap) * view.width;
  const x = outletX - outletFromLeft;
  const y = config.characterFootY * view.height - height;
  return { x, y, width, height, outletX, outletY: y + outlet.y * scale };
}
