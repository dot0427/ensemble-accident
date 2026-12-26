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
