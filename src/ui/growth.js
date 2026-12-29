// 色塊生長：吹對的地方（player.lit）沿著題目曲線長出硬邊低多邊形色塊。
//
// 設計見 docs/superpowers/specs/2026-12-29-growth-design.md
//
// 做法：每一段亮區段 [a, b] 沿著時間取「骨架點」（兩端的尖端、經過的刻度、曲線轉角），
// 每個骨架點往正上方、正下方各長出一個頂點，相鄰兩個骨架點之間切成兩個三角形。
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

/** 片段裡所有的曲線轉角：每個音的結尾（滑音開始）和下一個音的開頭（滑音結束） */
export function cornerTimes(segment) {
  const times = [];
  segment.notes.forEach((note, i) => {
    times.push(note.end);
    if (segment.notes[i + 1]) times.push(segment.notes[i + 1].start);
  });
  return times;
}

/**
 * 一段亮區段 [a, b] 的骨架點，依時間排序。
 * @param segment   這段亮區段所在的片段（track.segments 的其中一個）
 * @param breathLog Map：刻度索引 k → 吹氣值（Player 記的）
 * @returns Array<{ base, time, pitch, up, down }>
 *   base：骨架點本來的時間；time：錯開後的時間（頂點畫在這個時間的曲線位置）；
 *   pitch：曲線在 time 的高度；up、down：往上、往下的半寬（舞台高的比例）
 */
export function skeletonPoints(track, segment, a, b, breathLog, playerIndex, config = CONFIG) {
  const step = config.blockStep;

  // 1. 中間的骨架點：經過的刻度 ＋ 經過的曲線轉角（音和滑音的交界）
  const bases = cornerTimes(segment);
  for (let k = Math.ceil(a / step); k * step < b; k++) bases.push(k * step);
  const inner = bases
    .filter(time => time > a + SAME_TIME && time < b - SAME_TIME) // 只要 (a, b) 中間的；太靠近尖端的併進尖端
    .sort((x, y) => x - y)
    .filter((time, i, list) => i === 0 || time - list[i - 1] >= SAME_TIME); // 刻度和轉角重疊時只留一個

  // 2. 骨架點的寬度（還沒錯開）
  const points = [{ base: a, up: 0, down: 0 }]; // 起點尖端：寬度 0
  for (const base of inner) {
    // 吹氣值：前面最近的刻度（刻度本身就是它自己）；沒有紀錄就當成剛好在門檻（最細）
    // + 1e-9：浮點誤差，例如 1.2 ÷ 0.3 會算成 3.9999999999999996，要算成刻度 4
    const width = breathWidth(breathLog.get(Math.floor(base / step + 1e-9)), config);
    // 兩端收細：離尖端不到一個刻度間距的點按比例變細。最前端每越過一個刻度，那點從 0 慢慢打開，不會突然跳寬
    const ease = Math.min(1, (base - a) / step, (b - base) / step);
    // 上下兩個頂點各自乘一個 1 ± blockJitter 的係數，做出低多邊形的錯落感
    const ms = toMs(base);
    const jitter = salt => 1 + config.blockJitter * (2 * hash01(playerIndex, ms, salt) - 1);
    points.push({ base, up: width * ease * jitter(0), down: width * ease * jitter(1) });
  }
  points.push({ base: b, up: 0, down: 0 }); // 最前端尖端：寬度 0

  // 3. 時間錯開：整個骨架點（上下兩個頂點一起）往前或往後移一點，最多是「到較近鄰居的距離 × blockShift」。
  //    上下一起移，每一格左右兩邊都是直的，上緣一定在下緣上方，不會交叉翻折；
  //    移動量小於鄰居距離的一半，骨架點的前後順序也不會亂。尖端不移
  const last = segment.end - SAME_TIME; // 片段的範圍不含 end（sampleTrack 會回傳 null），取樣最晚到 end 前一點點
  return points.map((p, i) => {
    let time = p.base;
    if (i > 0 && i < points.length - 1) {
      const gap = Math.min(p.base - points[i - 1].base, points[i + 1].base - p.base);
      time += config.blockShift * (2 * hash01(playerIndex, toMs(p.base), 2) - 1) * gap;
    }
    return { base: p.base, time, pitch: sampleTrack(track, Math.min(time, last)), up: p.up, down: p.down };
  });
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

/**
 * 一格（相鄰兩個骨架點之間）的三角形。
 * @param left、right 骨架點 { time, pitch, up, down }
 * @param colors { top, core, bottom }：
 *   core 是 null（或省略）→ 一層：兩個三角形（上左、上右、下左）和（上右、下右、下左），都用 top
 *   core 有顏色 → 由上到下三層 top、core、bottom，分界在 +up × fusionCore 和 −down × fusionCore（雙人融合用）
 *   每一層的第二個三角形暗 blockShade，做出切面感
 * @returns Array<{ vertices: [V, V, V], color }>，V ＝ { time, pitch, offset }
 */
export function cellTriangles(left, right, { top, core = null, bottom = top }, config = CONFIG) {
  const at = (p, offset) => ({ time: p.time, pitch: p.pitch, offset });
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
 * @returns Array<{ vertices: [V, V, V], color }>，V ＝ { time, pitch, offset }：
 *   畫面座標 x ＝ timeToX(time)，y ＝ pitchToY(pitch) − offset × 舞台高（上方頂點 offset > 0，下方 < 0）
 */
export function growthTriangles(track, lit, breathLog, playerIndex, config = CONFIG, range = null, style = null) {
  const palette = config.blockColors[playerIndex];
  const triangles = [];
  lit.forEach((intervals, n) => {
    for (const [a, b] of intervals) {
      // 只能整段略過，不可以把區段裁短：裁短會改變尖端和收細的位置，形狀就變了
      if (range && (b <= range[0] || a >= range[1])) continue;
      let points = skeletonPoints(track, track.segments[n], a, b, breathLog, playerIndex, config);
      // 只有兩個尖端（中間沒經過刻度或轉角）：寬度都是 0、沒有面積。不畫，否則描邊會留下一條細線
      if (points.length < 3) continue;
      // 雙人融合：碰到的骨架點變胖（看它本來的時間，相鄰的格子才接得起來）
      if (style) points = points.map(p => ({ ...p, up: p.up * style.bulgeAt(p.base), down: p.down * style.bulgeAt(p.base) }));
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
