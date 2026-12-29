// 色塊生長：吹對的地方（player.lit）沿著題目曲線長出硬邊低多邊形色塊。
//
// 設計見 docs/superpowers/specs/2026-12-29-growth-design.md
//
// 做法：每一段亮區段 [a, b] 沿著時間取「骨架點」（兩端的尖端、經過的刻度、曲線轉角、滑音中間的點），
// 每個骨架點往曲線的上、下兩側各長出一個頂點，相鄰兩個骨架點之間切成兩個三角形。
// 「往上、往下」是沿著曲線的法線（垂直於曲線的方向）：這裡只算長多少（offset）和曲線的斜率（slope），
// 實際的方向要看畫面的比例（一秒幾像素、音高 1 幾像素），由 render.js 換算（見 render.js 的 normalPoint）。
//
// 輸出用「歌曲時間」當座標（不是畫面像素），也不看現在的時間 t，
// 只由 lit（吹對的時間）和 breathLog（每個刻度的吹氣值）決定。
// 這兩份紀錄只會往後加、不會改，所以已經長好的部分每一幀算出來都一樣，不會變形。
// 換成畫面座標（跟著題目捲動）是 render.js 的事。
// 這個檔案只做計算，不碰 Canvas，可以用 node --test 自動測試。

import { CONFIG } from '../game/config.js';
import { sampleTrack } from '../game/track.js';

// 兩個時間差小於這個值就當成同一點（例如 1.2 秒的轉角和 4 × 0.3 ＝ 1.2000000000000002 的刻度）
const SAME_TIME = 1e-6;

/**
 * 固定的雜湊：同樣的參數永遠得到同一個 [0, 1) 的數，用來代替亂數（每一幀都一樣，不會閃爍）。
 * @param playerIndex 0 是 1P，1 是 2P（兩人的錯落不一樣）
 * @param ms          骨架點的時間，換成整數毫秒（避免浮點誤差讓同一點算出不同結果）
 * @param salt        用途：0 上方寬度、1 下方寬度、2 時間錯開、3 顏色
 */
export function hash01(playerIndex, ms, salt) {
  // 把三個整數混在一起，再用位元運算打散（Math.imul 是 32 位元整數乘法）
  let h = Math.imul(ms | 0, 0x9e3779b1) ^ Math.imul(playerIndex + 1, 0x85ebca77) ^ Math.imul(salt + 1, 0xc2b2ae3d);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296; // >>> 0 變成 0 到 2³² − 1 的正整數，再除以 2³²
}

/** 時間 → 雜湊用的整數毫秒 */
export function toMs(time) {
  return Math.round(time * 1000);
}

/**
 * 吹氣值 → 色塊的基本半寬（舞台高的比例；還沒兩端收細、還沒錯落）。
 * 吹氣從門檻（breathThreshold）到 100 對應 blockWidth[0] 到 blockWidth[1]，超出範圍就夾住；
 * 沒有紀錄（undefined）當成剛好在門檻，也就是最細。
 */
export function breathWidth(breath, config = CONFIG) {
  const value = breath ?? config.breathThreshold;
  const u = Math.min(1, Math.max(0, (value - config.breathThreshold) / (100 - config.breathThreshold)));
  return config.blockWidth[0] + (config.blockWidth[1] - config.blockWidth[0]) * u;
}

/**
 * 一段亮區段 [a, b] 中間的骨架點（不含兩端的尖端），依時間排序：
 *   'tick'   經過的刻度（每 step 秒一個），之後會前後錯開一點，做出低多邊形的錯落感
 *   'corner' 曲線轉角（音和滑音的交界）
 *   'glide'  滑音中間的點（每段滑音切成 blockGlideParts 份），讓色塊跟著 S 形曲線彎
 * 轉角和滑音的點不錯開：錯開會讓色塊的邊切過轉角，露出底下的灰線。
 * @param step 刻度間距（遊戲中是 blockStep，結算的合奏作品是 artStep）
 * @returns Array<{ base, kind }>
 */
export function skeletonBases(segment, a, b, step, config = CONFIG) {
  const bases = [];
  segment.notes.forEach((note, i) => {
    const next = segment.notes[i + 1];
    bases.push({ base: note.end, kind: 'corner' });            // 音結束（滑音開始）
    if (!next) return;
    for (let j = 1; j < config.blockGlideParts; j++) {
      bases.push({ base: note.end + (next.start - note.end) * j / config.blockGlideParts, kind: 'glide' });
    }
    bases.push({ base: next.start, kind: 'corner' });          // 滑音結束（下一個音開始）
  });
  for (let k = Math.ceil(a / step); k * step < b; k++) bases.push({ base: k * step, kind: 'tick' });

  const inside = bases
    .filter(p => p.base > a + SAME_TIME && p.base < b - SAME_TIME) // 只要 (a, b) 中間的；太靠近尖端的併進尖端
    .sort((x, y) => x.base - y.base);
  // 刻度和轉角（或滑音點）重疊時只留一個，留轉角那個：轉角不能錯開
  const result = [];
  for (const p of inside) {
    const last = result[result.length - 1];
    if (last && p.base - last.base < SAME_TIME) {
      if (last.kind === 'tick') result[result.length - 1] = p;
      continue;
    }
    result.push(p);
  }
  return result;
}

/** 曲線在 time 的斜率（音高／秒），用前後一點點的高度差算；只取片段範圍內的點 */
function slopeAt(track, segment, time) {
  const t0 = Math.max(segment.start, time - 1e-4);
  const t1 = Math.min(segment.end - SAME_TIME, time + 1e-4);
  return (sampleTrack(track, t1) - sampleTrack(track, t0)) / (t1 - t0);
}

/**
 * 把骨架點放到曲線上：刻度點前後錯開一點時間，再取曲線在那個時間的高度和斜率。
 * 錯開時上下兩個頂點一起移，最多是「到較近鄰居的距離 × blockShift」：
 * 每一格左右兩邊都是直的，不會交叉翻折；移動量小於鄰居距離的一半，前後順序也不會亂。
 * @param points [{ base, kind, up, down }]，第一個和最後一個是尖端（kind 'tip'，不移）
 * @param hashPlayer 錯開用哪位玩家的雜湊（兩人錯落不同）
 * @returns Array<{ base, time, pitch, slope, up, down }>
 */
export function placePoints(track, segment, points, hashPlayer, config = CONFIG) {
  const last = segment.end - SAME_TIME; // 片段的範圍不含 end（sampleTrack 會回傳 null），取樣最晚到 end 前一點點
  return points.map((p, i) => {
    let time = p.base;
    if (p.kind === 'tick') {
      const gap = Math.min(p.base - points[i - 1].base, points[i + 1].base - p.base);
      time += config.blockShift * (2 * hash01(hashPlayer, toMs(p.base), 2) - 1) * gap;
    }
    const sampleAt = Math.min(time, last);
    return { base: p.base, time, pitch: sampleTrack(track, sampleAt), slope: slopeAt(track, segment, sampleAt), up: p.up, down: p.down };
  });
}

/**
 * 一段亮區段 [a, b] 的骨架點，依時間排序。
 * @param segment   這段亮區段所在的片段（track.segments 的其中一個）
 * @param breathLog Map：刻度索引 k → 吹氣值（Player 記的）
 * @returns Array<{ base, time, pitch, slope, up, down }>
 *   base：骨架點本來的時間；time：錯開後的時間（頂點畫在這個時間的曲線位置）；
 *   pitch、slope：曲線在 time 的高度和斜率（音高／秒）；up、down：往上、往下長多少（舞台高的比例）
 */
export function skeletonPoints(track, segment, a, b, breathLog, playerIndex, config = CONFIG) {
  const step = config.blockStep;
  const points = [{ base: a, kind: 'tip', up: 0, down: 0 }]; // 起點尖端：寬度 0
  for (const { base, kind } of skeletonBases(segment, a, b, step, config)) {
    // 吹氣值：前面最近的刻度（刻度本身就是它自己）
    // + 1e-9：浮點誤差，例如 1.2 ÷ 0.3 會算成 3.9999999999999996，要算成刻度 4
    const width = breathWidth(breathLog.get(Math.floor(base / step + 1e-9)), config);
    // 兩端收細：離尖端不到一個刻度間距的點按比例變細。最前端每越過一個刻度，那點從 0 慢慢打開，不會突然跳寬
    const ease = Math.min(1, (base - a) / step, (b - base) / step);
    if (kind === 'glide') {
      // 滑音中間的點：只要粗到蓋住灰線（blockGlideWidth），不跟吹氣變胖，也不錯落。
      // 陡的滑音一開始就幾乎轉成垂直，色塊如果和音符一樣胖，彎內側的頂點會往旁邊岔出去（鰭、尖刺）；
      // 這些點也很密（一段滑音約 0.03 秒一個），各自錯落會讓邊緣變成鋸齒
      const half = Math.min(width * ease, config.blockGlideWidth);
      points.push({ base, kind, up: half, down: half });
      continue;
    }
    // 上下兩個頂點各自乘一個 1 ± blockJitter 的係數，做出低多邊形的錯落感
    const ms = toMs(base);
    const jitter = salt => 1 + config.blockJitter * (2 * hash01(playerIndex, ms, salt) - 1);
    points.push({ base, kind, up: width * ease * jitter(0), down: width * ease * jitter(1) });
  }
  points.push({ base: b, kind: 'tip', up: 0, down: 0 }); // 最前端尖端：寬度 0
  return placePoints(track, segment, points, playerIndex, config);
}

/**
 * 顏色變暗：紅綠藍每個通道乘 (1 − amount)。用來做每一格第二個三角形的切面感。
 * @param hex    '#rrggbb'
 * @param amount 0 不變，1 全黑
 * @returns '#rrggbb'（小寫）
 */
export function shadeColor(hex, amount) {
  const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return '#' + channels.map(c => Math.round(c * (1 - amount)).toString(16).padStart(2, '0')).join('');
}

/** 這塊色塊夠不夠寬、值不值得畫：最寬的地方至少 blockMinWidth（合奏作品也用） */
export function isVisible(points, config = CONFIG) {
  return points.some(p => Math.max(p.up, p.down) >= config.blockMinWidth);
}

/**
 * 一格（相鄰兩個骨架點之間）的三角形。
 * @param left、right 骨架點 { time, pitch, up, down }
 * @param colors { top, core, bottom }：
 *   core 是 null（或省略）→ 一層：兩個三角形（上左、上右、下左）和（上右、下右、下左），都用 top
 *   core 有顏色 → 由上到下三層 top、core、bottom，分界在 +up × fusionCore 和 −down × fusionCore（雙人融合用）
 *   每一層的第二個三角形暗 blockShade，做出切面感
 * @returns Array<{ vertices: [V, V, V], color }>，V ＝ { time, pitch, slope, offset }
 */
export function cellTriangles(left, right, { top, core = null, bottom = top }, config = CONFIG) {
  const at = (p, offset) => ({ time: p.time, pitch: p.pitch, slope: p.slope ?? 0, offset });
  // 一層（一個四邊形）切成兩個三角形；upper、lower 是這一層上緣、下緣的 offset 算法
  const band = (upper, lower, color) => [
    { vertices: [at(left, upper(left)), at(right, upper(right)), at(left, lower(left))], color },
    { vertices: [at(right, upper(right)), at(right, lower(right)), at(left, lower(left))], color: shadeColor(color, config.blockShade) },
  ];
  const up = p => p.up;
  const down = p => -p.down;
  if (!core) return band(up, down, top);
  const coreUp = p => p.up * config.fusionCore;
  const coreDown = p => -p.down * config.fusionCore;
  return [...band(up, coreUp, top), ...band(coreUp, coreDown, core), ...band(coreDown, down, bottom)];
}

/**
 * 一位玩家所有色塊的三角形。
 * @param lit       每個片段的亮區段 lit[片段索引] = [[開始秒, 結束秒], ...]（Player 記的）
 * @param breathLog Map：刻度索引 k → 吹氣值（Player 記的）
 * @param range     [t0, t1] 畫面上看得到的時間範圍；整段在範圍外的亮區段略過（省計算）。省略 ＝ 全部都算
 * @param style     雙人融合用，省略 ＝ 一般的色塊（見 src/ui/fusion.js 的 fusionStyle）：
 *   bulgeAt(time)：骨架點（用它本來的時間）的寬度要乘幾倍
 *   coreColor({ key, mid })：這一格中間層要換成什麼顏色，null ＝ 不換。key 是算顏色用的時間，mid 是兩個骨架點中間的時間
 * @returns Array<{ vertices: [V, V, V], color }>，V ＝ { time, pitch, slope, offset }：
 *   頂點在曲線上 time 那一點，沿法線往上長 offset × 舞台高（上方頂點 offset > 0，下方 < 0），
 *   換成畫面座標見 render.js 的 normalPoint
 */
export function growthTriangles(track, lit, breathLog, playerIndex, config = CONFIG, range = null, style = null) {
  const palette = config.blockColors[playerIndex];
  const triangles = [];
  lit.forEach((intervals, n) => {
    for (const [a, b] of intervals) {
      // 只能整段略過，不可以把區段裁短：裁短會改變尖端和收細的位置，形狀就變了
      if (range && (b <= range[0] || a >= range[1])) continue;
      let points = skeletonPoints(track, track.segments[n], a, b, breathLog, playerIndex, config);
      // 雙人融合：碰到的骨架點變胖（看它本來的時間，相鄰的格子才接得起來）
      if (style) points = points.map(p => ({ ...p, up: p.up * style.bulgeAt(p.base), down: p.down * style.bulgeAt(p.base) }));
      // 整塊最寬都不到 blockMinWidth（吹氣只碰到刻度一兩幀）：畫出來只是 2–3 px 的小色點，不畫。
      // 只有兩個尖端（中間沒有骨架點）的寬度是 0，也在這裡略過，否則描邊會留下一條細線
      if (!isVisible(points, config)) continue;
      for (let i = 0; i + 1 < points.length; i++) {
        const left = points[i];
        const right = points[i + 1];
        // 這一格的顏色由「玩家 + 左邊骨架點的時間」決定；第一格的左邊是起點尖端 a，
        // a 會跟著畫面更新率差一點點，所以改用右邊骨架點（刻度或轉角，時間是固定的）
        const key = i === 0 ? right.base : left.base;
        const color = palette[Math.floor(hash01(playerIndex, toMs(key), 3) * palette.length)];
        // 雙人融合時，這一格中間層可能換成合作色（上下層還是自己的顏色）
        const core = style ? style.coreColor({ key, mid: (left.base + right.base) / 2 }) : null;
        triangles.push(...cellTriangles(left, right, { top: color, core }, config));
      }
    }
  });
  return triangles;
}
