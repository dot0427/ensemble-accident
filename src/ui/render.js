// 畫面：把遊戲狀態畫到 Canvas 上。這個檔案只負責「畫」，不做判定。
//
// 配置（見設計文件「畫面」）：
//   1P 的音符從左邊緣往右走，偵測條在畫面寬 30%，過了偵測條繼續走到正中央消失
//   2P 的音符從右邊緣往左走，偵測條在畫面寬 70%，同樣走到正中央消失
//   正中央是碰撞區（第 2 步會讓形狀在這裡疊在一起）
//
// 座標單位是 CSS 像素；高解析度螢幕的縮放由 main.js 處理。

import { isBlowing } from '../game/judge.js';

export const COLORS = {
  paper: '#FAF9F6',
  ink: '#1B1830',
  mute: '#6B6684',
  line: '#D8D3C8',
  noteGray: '#CFCAC0',
  // 兩位玩家的亮色，呼應角色設定圖的服裝（1P 紫褲子、2P 紅外套）
  player: ['#6B5BD2', '#D2384A'],
};

/**
 * 時間 → 橫向位置。音符在 time 這個時間點抵達偵測條。
 * @param time        要換算的時間（秒），例如音符的開始時間
 * @param t           現在的歌曲時間（秒）
 * @param playerIndex 0 是 1P（從左邊來），1 是 2P（從右邊來）
 * @param width       畫面寬度
 */
export function timeToX(time, t, playerIndex, width, config) {
  // 速度：leadIn 秒內，從邊緣走到 1P 的偵測條（兩人同速）
  const speed = (config.barX[0] * width) / config.leadIn;
  const barX = config.barX[playerIndex] * width;
  return playerIndex === 0
    ? barX - (time - t) * speed
    : barX + (time - t) * speed;
}

/** 音高 → 縱向位置：pitch 1 在畫面高 20% 處，pitch 0 在 80% 處 */
export function pitchToY(pitch, height) {
  // 先乘高度再相減，避免 0.8 − 0.6 這種小數相減產生的浮點誤差
  return height * 0.8 - height * 0.6 * pitch;
}

/**
 * 畫一整個畫面。
 * @param ctx  Canvas 2D context
 * @param view { width, height }
 * @param state.notesByPlayer [1P 的音符, 2P 的音符]（秒為單位）
 * @param state.players       [Player, Player]
 * @param state.t             現在的歌曲時間（秒）
 */
export function drawFrame(ctx, { width, height }, { notesByPlayer, players, t, config }) {
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, width, height);

  drawGuides(ctx, width, height, config);

  // 音符的粗細 ＝ 音高容許範圍的高度：玩家的點落在音符條裡面，就代表音高有對準
  const noteThickness = 2 * config.pitchTolerance * 0.6 * height;

  players.forEach((player, i) => {
    const notes = notesByPlayer[i];
    // 只畫自己那半邊：1P 在左半、2P 在右半（音符走到中央就消失）
    ctx.save();
    ctx.beginPath();
    ctx.rect(i === 0 ? 0 : width / 2, 0, width / 2, height);
    ctx.clip();
    notes.forEach((note, n) => drawNote(ctx, note, player.lit[n] || [], i, t, width, height, noteThickness, config));
    ctx.restore();

    drawPlayerDot(ctx, player, i, width, height, config);
    drawLostHint(ctx, player, i, width, height, config);
    drawHitRate(ctx, player, notes, i, width);
  });
}

/** 偵測條（兩條直線）和中央碰撞區的虛線 */
function drawGuides(ctx, width, height, config) {
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 2;
  for (const ratio of config.barX) {
    ctx.beginPath();
    ctx.moveTo(ratio * width, height * 0.12);
    ctx.lineTo(ratio * width, height * 0.88);
    ctx.stroke();
  }
  ctx.setLineDash([6, 8]);
  ctx.beginPath();
  ctx.moveTo(width / 2, height * 0.12);
  ctx.lineTo(width / 2, height * 0.88);
  ctx.stroke();
  ctx.setLineDash([]);
}

/** 一個音符：灰色底條，亮的區段用玩家顏色疊上去 */
function drawNote(ctx, note, litIntervals, playerIndex, t, width, height, thickness, config) {
  const xStart = timeToX(note.start, t, playerIndex, width, config);
  const xEnd = timeToX(note.end, t, playerIndex, width, config);
  const left = Math.min(xStart, xEnd);
  const right = Math.max(xStart, xEnd);
  if (right < 0 || left > width) return; // 不在畫面上，不用畫

  const y = pitchToY(note.pitch, height) - thickness / 2;
  ctx.fillStyle = COLORS.noteGray;
  ctx.beginPath();
  ctx.roundRect(left, y, right - left, thickness, thickness / 2);
  ctx.fill();

  ctx.fillStyle = COLORS.player[playerIndex];
  for (const [from, to] of litIntervals) {
    const xa = timeToX(from, t, playerIndex, width, config);
    const xb = timeToX(to, t, playerIndex, width, config);
    ctx.fillRect(Math.min(xa, xb), y, Math.abs(xb - xa), thickness);
  }
}

/** 玩家的音高點：畫在自己的偵測條上，吹氣時放大並填滿顏色 */
function drawPlayerDot(ctx, player, playerIndex, width, height, config) {
  const blowing = isBlowing(player.last, config);
  const x = config.barX[playerIndex] * width;
  const y = pitchToY(player.last.pitch, height);
  ctx.beginPath();
  ctx.arc(x, y, blowing ? 14 : 9, 0, Math.PI * 2);
  ctx.fillStyle = blowing ? COLORS.player[playerIndex] : COLORS.paper;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = COLORS.ink;
  ctx.stroke();
}

/**
 * 手勢模式下找不到這位玩家的手（active 為 false）時，在圓點旁邊提示。
 * 文字朝畫面中間寫：1P 寫在圓點右邊、2P 寫在左邊，才不會跑出畫面。鍵盤模式 active 永遠是 true，不會出現。
 */
function drawLostHint(ctx, player, playerIndex, width, height, config) {
  if (player.last.active) return;
  const x = config.barX[playerIndex] * width;
  const y = pitchToY(player.last.pitch, height);
  ctx.font = '600 18px "PingFang TC", "Microsoft JhengHei", sans-serif';
  ctx.fillStyle = COLORS.player[playerIndex];
  ctx.textBaseline = 'middle';
  ctx.textAlign = playerIndex === 0 ? 'left' : 'right';
  ctx.fillText('找不到手', playerIndex === 0 ? x + 22 : x - 22, y);
}

/** 左上角（1P）、右上角（2P）顯示目前累積的命中率 */
function drawHitRate(ctx, player, notes, playerIndex, width) {
  const text = `${playerIndex + 1}P　命中率 ${Math.round(player.hitRate(notes) * 100)}%`;
  ctx.font = '600 20px "PingFang TC", "Microsoft JhengHei", sans-serif';
  ctx.fillStyle = COLORS.player[playerIndex];
  ctx.textBaseline = 'top';
  ctx.textAlign = playerIndex === 0 ? 'left' : 'right';
  ctx.fillText(text, playerIndex === 0 ? 24 : width - 24, 24);
}
