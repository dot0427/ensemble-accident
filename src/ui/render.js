// 畫面：把遊戲狀態畫到 Canvas 上。這個檔案只負責「畫」，不做判定。
//
// 配置（見 docs/superpowers/specs/2026-12-27-visual-skeleton-design.md「畫面」）：
//   1P 的題目曲線從左邊緣往右走，經過偵測條（config.barX[0]）後繼續走到正中央消失
//   2P 的題目曲線從右邊緣往左走，偵測條在 config.barX[1]，同樣走到正中央消失
//   正中央之後會是兩人色塊相遇、融合的地方
//
// 座標單位是 CSS 像素；高解析度螢幕的縮放由 main.js 處理。

import { isBlowing } from '../game/judge.js';
import { sampleTrack, trackDuration } from '../game/track.js';
import { placeCharacter } from './layout.js';
import { drawCorner } from './feedback.js';
import { growthTriangles, shadeColor } from './growth.js';
import { fusionStyle, bridgeColor, duetTriangles } from './fusion.js';

// 畫曲線時每隔幾秒取樣一個點（1/60 秒：捲動一幀大約走這麼多，線看起來是平滑的）
const SAMPLE_STEP = 1 / 60;

export const COLORS = {
  paper: '#FAF4F1', // 從角色設定圖的背景取色（和 index.html 的 --paper 一樣）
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
 * 曲線上的點 (x, y) 沿法線（垂直於曲線的方向）往上移 length 像素後的位置；length 是負的就往下。
 * 色塊的頂點用這個長出來：平的地方就是正上方、正下方；陡的滑音上會往斜側長，厚度才不會被壓扁。
 * @param slope 曲線的斜率（音高／秒，見 growth.js 的 skeletonPoints）
 * @param sx    時間每秒在畫面上走幾像素（1P 時間越晚越左邊，是負的；2P 是正的）
 * @param sy    音高 1 在畫面上幾像素（音高越高 y 越小，這裡給正數）
 * @returns [x, y]
 */
export function normalPoint(x, y, slope, sx, sy, length) {
  // 曲線在畫面上的方向（切線）是 (sx, −slope × sy)；垂直於它的方向有兩個：±(slope × sy, sx)。
  // 取 y 往上（y 變小）的那個：sx > 0 時是 −(slope × sy, sx)，sx < 0 時是 +(slope × sy, sx)
  const flip = sx > 0 ? -1 : 1;
  const nx = flip * slope * sy;
  const ny = flip * sx;
  const len = Math.hypot(nx, ny);
  return [x + (nx / len) * length, y + (ny / len) * length];
}

/**
 * 一條直的線 x ＝ x0 穿過一群三角形時，碰到的最上、最下的 y。用來量色塊在中線上實際的上下緣。
 * @param triangles 畫面座標的三角形 [[x, y] × 3]（多邊形也可以）
 * @returns [最上 y, 最下 y]，都沒碰到是 null
 */
export function spanAtX(triangles, x0) {
  let top = Infinity;
  let bottom = -Infinity;
  for (const pts of triangles) {
    pts.forEach(([x1, y1], i) => {
      const [x2, y2] = pts[(i + 1) % pts.length];
      if ((x1 - x0) * (x2 - x0) > 0) return;          // 這條邊整條在線的同一側
      const ys = x1 === x2 ? [y1, y2] : [y1 + (y2 - y1) * (x0 - x1) / (x2 - x1)]; // 邊和線的交點
      for (const y of ys) { top = Math.min(top, y); bottom = Math.max(bottom, y); }
    });
  }
  return top === Infinity ? null : [top, bottom];
}

/**
 * 畫面上看得到的時間範圍 [t0, t1]：t1 是剛好在畫面邊緣的時間（leadIn 秒後才到偵測條），
 * t0 是剛好走到正中央的時間。2P 左右對稱，所以兩人的範圍一樣。
 */
export function visibleTimeRange(t, config) {
  const [bar] = config.barX;
  // 從偵測條走到中央的距離是 (0.5 − bar) 個畫面寬，捲動速度是每秒 bar ÷ leadIn 個畫面寬
  return [t - config.leadIn * (0.5 - bar) / bar, t + config.leadIn];
}

/**
 * 畫一整個畫面。
 * @param ctx  Canvas 2D context
 * @param view { width, height }
 * @param state.tracksByPlayer [1P 的題目曲線, 2P 的題目曲線]（見 track.js）
 * @param state.players       [Player, Player]
 * @param state.t             現在的歌曲時間（秒）
 * @param state.characters    [1P 的人物, 2P 的人物]，每個是 { image, outlet, mirror, faceImage, faces } 或 null；可以省略
 * @param state.faces         [1P 的表情, 2P 的表情]（'normal'、'happy'、'surprised'、'note'，見 feedback.js 的 FaceState）；可以省略
 *
 * 圖層由下到上：底色 → 中央虛線 → 灰色曲線 → 人物 → 色塊（吹對的地方，見 growth.js）→ 中線上的融合連接面（見 fusion.js）
 *              → 偵測條 → 連接線 → 音高點 → 「找不到手」
 *              → 最上層：上方兩角的判定回饋（表情、判定字、Combo、命中率）
 */
export function drawFrame(ctx, { width, height }, { tracksByPlayer, players, t, config, characters = [], faces = ['normal', 'normal'] }) {
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, width, height);

  drawCenterLine(ctx, width, height);

  // 曲線的粗細：故意比判定範圍（2 × 容許誤差 × 音域高度）細，點在線上一定算對準（見 config.js 的 trackLineWidth）
  const trackThickness = config.trackLineWidth * height;

  players.forEach((_, i) => {
    clipToHalf(ctx, i, width, height);
    drawTrack(ctx, tracksByPlayer[i], i, t, { width, height }, trackThickness, config);
    ctx.restore();
  });

  // 人物畫在曲線上面（使用者 2026-12-27 決定：灰線在人物後面，人物完整）；圖還沒載入的位置是 null
  const placements = players.map((_, i) => drawCharacter(ctx, characters[i], i, { width, height }, config));

  // 色塊畫在人物上面（美術規格書第 05 節：生成面在人物圖層上方），在偵測條和音高點下面（操作提示不能被遮）
  // 雙人融合：兩人一起吹對、色塊碰到的地方，走到中央附近時變胖、中間換成合作色（見 fusion.js）
  const centerTime = visibleTimeRange(t, config)[0]; // 現在正好走到中央的歌曲時間
  const lits = players.map(p => p.lit);
  const style = fusionStyle(tracksByPlayer, lits, centerTime, config);
  const shapes = players.map((player, i) => {
    clipToHalf(ctx, i, width, height);
    const shape = drawGrowth(ctx, tracksByPlayer[i], player, i, t, { width, height }, config, style);
    ctx.restore();
    return shape;
  });
  // 中線上的連接面：中央這一刻兩人碰到才有，把左右兩邊接起來（不裁切，畫在中線兩側）
  drawBridge(ctx, shapes, bridgeColor(tracksByPlayer, lits, centerTime, config), centerTime, { width, height }, config);

  drawBars(ctx, width, height, config);

  players.forEach((player, i) => {
    if (placements[i]) drawConnector(ctx, placements[i], player, i, width, height, config);
    drawPlayerDot(ctx, player, i, width, height, config);
    drawLostHint(ctx, player, i, width, height, config);
  });

  // 最上層：上方兩角的判定回饋（表情、判定字、Combo、命中率），見 feedback.js
  players.forEach((player, i) => drawCorner(ctx, {
    player, playerIndex: i, track: tracksByPlayer[i], face: faces[i], character: characters[i], t, view: { width, height }, config,
  }));
}

/**
 * 結算畫面的合奏作品：整首歌攤平在一張橫長的畫布上，兩人的色塊疊在同一條旋律上（算法見 fusion.js 的 duetTriangles）。
 * 先鋪底色（再玩一次時會整張蓋掉上一局的），畫灰線，再畫色塊。
 * x ＝ 左右各留寬 × 3% 的邊界，中間照歌曲時間平均分配；y 和遊戲中一樣用 pitchToY（音高 0–1 佔高度的 60%）。
 * @param view { width, height }：CSS 像素
 * @param tracks  [1P 的曲線, 2P 的曲線]；players：兩位玩家（要用 lit、breathLog）
 */
export function drawDuetArt(ctx, { width, height }, { tracks, players, config }) {
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, width, height);
  const margin = width * 0.03;
  const duration = trackDuration(tracks[0]);
  const toX = time => margin + (time / duration) * (width - 2 * margin);

  // 灰線：每個片段一條，平頭（和遊戲中 drawTrack 的畫法一樣，只是 x 換成作品的）
  ctx.lineWidth = config.trackLineWidth * height;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = COLORS.noteGray;
  for (const seg of tracks[0].segments) {
    const last = seg.end - 1e-6; // 片段的範圍不含 end，取樣最晚到 end 前一點點
    const point = time => [toX(time), pitchToY(sampleTrack(tracks[0], Math.min(time, last)), height)];
    ctx.beginPath();
    ctx.moveTo(...point(seg.start));
    for (let time = seg.start + SAMPLE_STEP; time < seg.end; time += SAMPLE_STEP) ctx.lineTo(...point(time));
    ctx.lineTo(...point(seg.end));
    ctx.stroke();
  }

  const triangles = duetTriangles(tracks, players.map(p => p.lit), players.map(p => p.breathLog ?? new Map()), config);
  const sx = (width - 2 * margin) / duration; // 時間每秒幾像素
  fillShapes(ctx, toScreen(triangles, v => normalPoint(toX(v.time), pitchToY(v.pitch, height), v.slope, sx, height * 0.6, v.offset * height)));
}

/**
 * 只畫自己那半邊：1P 在左半、2P 在右半（曲線和色塊走到中央就消失）。
 * 會先 ctx.save()，畫完要自己 ctx.restore()。
 */
function clipToHalf(ctx, playerIndex, width, height) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(playerIndex === 0 ? 0 : width / 2, 0, width / 2, height);
  ctx.clip();
}

/** 中央的虛線（之後兩人色塊相遇的地方） */
function drawCenterLine(ctx, width, height) {
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 8]);
  ctx.beginPath();
  ctx.moveTo(width / 2, height * 0.12);
  ctx.lineTo(width / 2, height * 0.88);
  ctx.stroke();
  ctx.setLineDash([]);
}

/** 偵測條（兩條直線）：畫在人物上面，人物圖才不會把它擋住 */
function drawBars(ctx, width, height, config) {
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 2;
  for (const ratio of config.barX) {
    ctx.beginPath();
    ctx.moveTo(ratio * width, height * 0.12);
    ctx.lineTo(ratio * width, height * 0.88);
    ctx.stroke();
  }
}

/**
 * 一位玩家的題目曲線：每個片段畫成灰色粗線（吹對的地方另外畫色塊蓋上去，見 drawGrowth）。
 * 只畫畫面上看得到的時間範圍（visibleTimeRange）。
 */
function drawTrack(ctx, track, playerIndex, t, view, thickness, config) {
  const [t0, t1] = visibleTimeRange(t, config);
  ctx.lineWidth = thickness;
  // 平頭：線的兩端剛好停在時間的邊界。圓頭會在兩端各多出半個線寬（約 0.46 秒），
  // 灰線會比判定的範圍早出現、晚消失，休止的斷開也會被蓋掉（畫面就不等於判定了）
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = COLORS.noteGray;
  for (const seg of track.segments) {
    if (seg.end <= t0 || seg.start >= t1) continue; // 整段不在畫面上
    strokeTrackPart(ctx, track, seg, seg.start, seg.end, playerIndex, t, view, config);
  }
}

/**
 * 一位玩家的色塊：growth.js 算出歌曲時間座標的三角形，這裡換成畫面座標畫出來。
 * 三角形的時間和曲線用同一套 timeToX、pitchToY，所以色塊一定貼著題目、跟著題目捲動。
 * @param style 雙人融合的 style（見 fusion.js 的 fusionStyle）
 * @returns 畫出來的三角形 [{ points, color, from, to }]（見 toScreen），中線的連接面要量它的上下緣
 */
function drawGrowth(ctx, track, player, playerIndex, t, view, config, style) {
  const triangles = growthTriangles(
    track, player.lit, player.breathLog ?? new Map(), playerIndex, config, visibleTimeRange(t, config), style,
  );
  // 時間每秒、音高每 1 在畫面上走幾像素（normalPoint 算法線方向用）。timeToX 是直線，兩點相減就是斜率
  const sx = timeToX(1, 0, playerIndex, view.width, config) - timeToX(0, 0, playerIndex, view.width, config);
  const sy = view.height * 0.6;
  // 頂點 → 畫面座標：先找曲線上的點，再沿法線長 offset × 舞台高
  const shapes = toScreen(triangles, v => normalPoint(
    timeToX(v.time, t, playerIndex, view.width, config), pitchToY(v.pitch, view.height), v.slope, sx, sy, v.offset * view.height,
  ));
  fillShapes(ctx, shapes);
  return shapes;
}

/**
 * 中線上的連接面：量兩人色塊在中線上實際的上下緣，左邊接 1P、右邊接 2P，中間連成一個四邊形（切成兩個三角形）。
 * 直接量畫出來的色塊，所以一定對齊（含錯落、變胖、快停止時的收細）；任一邊在中線上沒有色塊就不畫。
 * 只量涵蓋中央這一刻（centerTime）的那一格：陡的滑音剛走過中央時，滑音的細帶會斜斜地跨過中線（被裁掉看不到），
 * 全部都量的話，接縫會被拉成一根和滑音一樣高的柱子
 * @param shapes [1P 的三角形, 2P 的三角形]（drawGrowth 的回傳值）
 * @param color  連接面的顏色（fusion.js 的 bridgeColor）；null ＝ 這一刻沒碰到，不畫
 */
function drawBridge(ctx, shapes, color, centerTime, { width }, config) {
  if (!color) return;
  const cx = width / 2;
  const atCenter = shape => shape.from <= centerTime && centerTime <= shape.to;
  const [left, right] = shapes.map(list => spanAtX(list.filter(atCenter).map(shape => shape.points), cx));
  if (!left || !right) return;
  const lx = cx - width * config.fusionBridge;
  const rx = cx + width * config.fusionBridge;
  fillShapes(ctx, [
    { points: [[lx, left[0]], [rx, right[0]], [lx, left[1]]], color },
    { points: [[rx, right[0]], [rx, right[1]], [lx, left[1]]], color: shadeColor(color, config.blockShade) },
  ]);
}

/**
 * 三角形的頂點換成畫面座標：[{ vertices, color }] → [{ points: [[x, y] × 3], color, from, to }]
 * from、to 是這個三角形涵蓋的歌曲時間（頂點時間的最小、最大），連接面用來找中央那一格
 */
function toScreen(triangles, vertexToScreen) {
  return triangles.map(({ vertices, color }) => {
    const times = vertices.map(v => v.time);
    return { points: vertices.map(vertexToScreen), color, from: Math.min(...times), to: Math.max(...times) };
  });
}

/** 把一組畫面座標的三角形填色畫出來（色塊、連接面、結算的合奏作品共用） */
function fillShapes(ctx, shapes) {
  ctx.lineWidth = 1;
  ctx.lineJoin = 'round';
  for (const { points, color } of shapes) {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (const point of points.slice(1)) ctx.lineTo(...point);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    // 用同色描一次細邊：相鄰兩個三角形之間的抗鋸齒會留下一條淡淡的底色細縫，描邊把它蓋住
    ctx.strokeStyle = color;
    ctx.stroke();
  }
}

/** 沿著曲線把時間 [from, to] 這一段畫成一條線（會先和畫面上看得到的範圍取交集） */
function strokeTrackPart(ctx, track, seg, from, to, playerIndex, t, view, config) {
  const [t0, t1] = visibleTimeRange(t, config);
  const a = Math.max(from, t0);
  const b = Math.min(to, t1);
  if (a >= b) return;
  // 片段的範圍不含 end（取樣會得到 null），所以取樣時間最晚是 end 前一點點
  const last = seg.end - 1e-6;
  const point = time => {
    const pitch = sampleTrack(track, Math.min(time, last));
    return [timeToX(time, t, playerIndex, view.width, config), pitchToY(pitch, view.height)];
  };
  ctx.beginPath();
  ctx.moveTo(...point(a));
  for (let time = a + SAMPLE_STEP; time < b; time += SAMPLE_STEP) ctx.lineTo(...point(time));
  ctx.lineTo(...point(b)); // 最後一點補在結尾
  ctx.stroke();
}

/**
 * 畫一位玩家的人物圖。圖片還沒載入完成或載入失敗（naturalWidth 是 0）就不畫，回傳 null。
 * @param character { image, outlet, mirror } 或 null
 * @returns 擺放位置（見 layout.js 的 placeCharacter），沒畫就是 null
 */
function drawCharacter(ctx, character, playerIndex, view, config) {
  const image = character?.image;
  if (!image || !image.complete || !image.naturalWidth) return null;
  const place = placeCharacter(
    { imageWidth: image.naturalWidth, imageHeight: image.naturalHeight, outlet: character.outlet, mirror: character.mirror },
    config.barX[playerIndex], view, config,
  );
  ctx.save();
  if (character.mirror) {
    // 左右翻轉：把原點移到圖的右邊，再把 x 軸反過來畫
    ctx.translate(place.x + place.width, place.y);
    ctx.scale(-1, 1);
    ctx.drawImage(image, 0, 0, place.width, place.height);
  } else {
    ctx.drawImage(image, place.x, place.y, place.width, place.height);
  }
  ctx.restore();
  return place;
}

/**
 * 從樂器出口連到音高點的細線（美術規格書的「平滑連接段」）。
 * 出口在偵測條外側一點（人物往外站，見 layout.js），音高點在偵測條上，中間用一條往中央微彎的曲線接起來。
 */
function drawConnector(ctx, place, player, playerIndex, width, height, config) {
  const x = config.barX[playerIndex] * width;
  const y = pitchToY(player.last.pitch, height);
  const bend = (playerIndex === 0 ? 1 : -1) * 0.03 * width; // 1P 往右彎、2P 往左彎（都是往中央）
  ctx.beginPath();
  ctx.moveTo(place.outletX, place.outletY);
  ctx.quadraticCurveTo((place.outletX + x) / 2 + bend, (place.outletY + y) / 2, x, y);
  ctx.strokeStyle = COLORS.player[playerIndex];
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.stroke();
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
