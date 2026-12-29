// 雙人融合：兩人一起吹對的色塊在中央碰到時融合；結算時畫整首歌的合奏作品。
//
// 設計見 docs/superpowers/specs/2026-12-29-fusion-design.md（色塊本身見 src/ui/growth.js）
//
// 「碰到」＝ 同一個時間點兩人都吹對，而且兩人的題目曲線高度夠近（色塊沿著曲線長，不是沿著音高點）。
// 吹對的紀錄（lit）只會往後加、不會改，所以一個時間點碰到了就永遠是碰到的：
// 色塊還沒走到中央就已經決定好會不會融合，走到中央時不會閃爍。
//
// 這個檔案只做計算，不碰 Canvas，可以用 node --test 自動測試。
// 不 import render.js（render.js 會 import 這裡，互相 import 容易出錯）：
// 「現在正在中央的歌曲時間」由呼叫的人算好傳進來（centerTime）。

import { CONFIG } from '../game/config.js';
import { sampleTrack } from '../game/track.js';
import { hash01, toMs, breathWidth, shadeColor, cornerTimes, cellTriangles } from './growth.js';

/** 曲線在 time 的高度；剛好在片段結尾（sampleTrack 不含 end，會回傳 null）時往前取一點點 */
function pitchAt(track, time) {
  return sampleTrack(track, time) ?? sampleTrack(track, time - 1e-6);
}

/** time 落在哪一段亮區段 [a, b]（a ≤ time ≤ b），所有片段都找；沒有就是 null */
function litIntervalAt(lit, time) {
  for (const intervals of lit) {
    for (const interval of intervals) {
      if (interval[0] <= time && time <= interval[1]) return interval;
    }
  }
  return null;
}

/**
 * 時間 time 兩人的色塊有沒有碰到：兩人都吹對，而且兩條曲線的高度差不超過 fusionReach。
 * 現在兩人吹同一個旋律，曲線完全重疊，所以「兩人都吹對」就是碰到；高度差是給以後兩人旋律不同時用的。
 * @param tracks [1P 的曲線, 2P 的曲線]
 * @param lits   [1P 的 lit, 2P 的 lit]
 */
export function touchingAt(time, tracks, lits, config = CONFIG) {
  if (!litIntervalAt(lits[0], time) || !litIntervalAt(lits[1], time)) return false;
  const p1 = pitchAt(tracks[0], time);
  const p2 = pitchAt(tracks[1], time);
  if (p1 === null || p2 === null) return false;
  // 音高 0–1 佔舞台高的 60%（見 render.js 的 pitchToY），換成舞台高的比例再比
  return Math.abs(p1 - p2) * 0.6 <= config.fusionReach + 1e-12;
}

/**
 * 融合區的變胖倍率：離中央 fusionZone 秒以外是 1，越靠近中央越胖，到中央是 fusionBulge。
 * 已經過了中央的部分（time < centerTime）維持 fusionBulge：那部分雖然被裁掉看不到，
 * 但它是中線上那一格的左端，如果縮回 1，中線上的色塊每過一個骨架點就會突然變瘦一次（閃爍）。
 * 中間用 smoothstep（3s² − 2s³）平滑變化。centerTime 越大（時間往前走），同一個時間點只會越來越胖。
 * 這是色塊「長好就不再變」唯一的例外：只在融合區裡、只在碰到的地方（呼叫的人負責判斷碰到）。
 * @param time       色塊上某一點的歌曲時間
 * @param centerTime 現在正好走到中央的歌曲時間（render.js 的 visibleTimeRange(t)[0]）
 */
export function bulgeFactor(time, centerTime, config = CONFIG) {
  const u = Math.max(0, (time - centerTime) / config.fusionZone); // 0 ＝ 在中央（或已經過了），1 ＝ 融合區外緣
  if (u > 1) return 1;
  const s = 1 - u;
  return 1 + (config.fusionBulge - 1) * (3 * s * s - 2 * s * s * s);
}

/**
 * 合作色：由時間決定（固定的雜湊），兩位玩家用同一個雜湊，所以同一個時間點兩邊的合作色一樣，接起來像同一塊。
 * @param keyTime 這一格算顏色用的時間（和 growth.js 一樣的 key）
 */
export function coopColor(keyTime, config = CONFIG) {
  const colors = config.fusionColors;
  return colors[Math.floor(hash01(0, toMs(keyTime), 4) * colors.length)];
}

/**
 * 遊戲中給 growthTriangles 的 style（見 growth.js）：融合區裡碰到的地方變胖、中間層換成合作色。
 * 兩位玩家用同一個 style（合作色只和時間有關）。
 */
export function fusionStyle(tracks, lits, centerTime, config = CONFIG) {
  // 融合區：中央前面 fusionZone 秒以內；已經過了中央的也算（理由同 bulgeFactor：中線上那一格不能忽然沒了合作色）
  const inZone = time => time <= centerTime + config.fusionZone;
  return {
    bulgeAt: time => (touchingAt(time, tracks, lits, config) ? bulgeFactor(time, centerTime, config) : 1),
    coreColor: ({ key, mid }) => (inZone(mid) && touchingAt(mid, tracks, lits, config) ? coopColor(key, config) : null),
  };
}

/**
 * 中線上的連接面：中央這一刻兩人的色塊碰到，就在中線兩側各 fusionBridge 寬的地方畫一個四邊形（兩個三角形），
 * 左邊接 1P 的色塊、右邊接 2P 的色塊。沒碰到就是空陣列。
 * 高度跟著兩人那一刻的粗細（含兩端收細、乘 fusionBulge，不加錯落），所以一人快停止時連接面也跟著變細。
 * 顏色每個刻度間距換一次（像色塊一格一格流進中央），同一個刻度間距內不變，不會閃爍。
 * @param breathLogs [1P 的 breathLog, 2P 的 breathLog]
 * @returns Array<{ vertices: [B, B, B], color }>，B ＝ { dx, pitch, offset }：
 *   畫面 x ＝ 寬 × (0.5 + dx)，y ＝ pitchToY(pitch) − offset × 舞台高
 */
export function bridgeTriangles(tracks, lits, breathLogs, centerTime, config = CONFIG) {
  if (!touchingAt(centerTime, tracks, lits, config)) return [];
  const step = config.blockStep;
  const k = Math.floor(centerTime / step + 1e-9); // 現在在第幾個刻度間距（+ 1e-9：浮點誤差）
  // 兩位玩家各自在中央那一刻的位置和半寬
  const sides = [0, 1].map(i => {
    const [a, b] = litIntervalAt(lits[i], centerTime);
    const ease = Math.min(1, (centerTime - a) / step, (b - centerTime) / step); // 和色塊一樣兩端收細
    const half = breathWidth(breathLogs[i].get(k), config) * ease * config.fusionBulge;
    return { pitch: pitchAt(tracks[i], centerTime), half };
  });
  const at = (i, dx, top) => ({ dx, pitch: sides[i].pitch, offset: top ? sides[i].half : -sides[i].half });
  const leftTop = at(0, -config.fusionBridge, true);
  const leftBottom = at(0, -config.fusionBridge, false);
  const rightTop = at(1, config.fusionBridge, true);
  const rightBottom = at(1, config.fusionBridge, false);
  const colors = config.fusionColors;
  const color = colors[Math.floor(hash01(0, k, 5) * colors.length)];
  return [
    { vertices: [leftTop, rightTop, leftBottom], color },
    { vertices: [rightTop, rightBottom, leftBottom], color: shadeColor(color, config.blockShade) },
  ];
}

/**
 * 結算的合奏作品：整首歌兩人的色塊疊在同一條旋律上（用 1P 的曲線）。
 *   只有 1P 吹對 → 1P 冷色；只有 2P 吹對 → 2P 暖色；
 *   兩人都吹對（碰到）→ 變胖，分三層：上層 1P、中間合作色、下層 2P；
 *   兩人都沒吹對 → 不畫，留下灰線。
 * 和遊戲中一樣只從 lit、breathLog 算，所以作品一定和實際玩的結果一致。
 *
 * 跟遊戲中不同的地方：
 *   - 格子比較粗（每 artStep 秒一格）：整首歌要擠進結算畫面的寬度，照遊戲的 0.3 秒一格會變成細碎的條紋
 *   - 上、下半寬分開算：上層是 1P、下層是 2P，所以上半寬跟 1P 的吹氣、下半寬跟 2P 的吹氣
 *     （那個時間點那人沒吹對，就借另一人的）
 *   - 變胖看骨架點，不看整格：從一人吹對過渡到兩人吹對的那一格是斜的，不會有垂直的斷差
 *
 * @param tracks     [1P 的曲線, 2P 的曲線]（兩人同一個旋律）
 * @param lits       [1P 的 lit, 2P 的 lit]
 * @param breathLogs [1P 的 breathLog, 2P 的 breathLog]
 * @returns Array<{ vertices: [V, V, V], color }>，V ＝ { time, pitch, offset }，offset 是作品高度的比例
 */
export function duetTriangles(tracks, lits, breathLogs, config = CONFIG) {
  const triangles = [];
  // 用 1P 的片段切法去拿兩人的 lit[n]：現在兩人吹同一個旋律，片段切法一樣。
  // 以後兩人的旋律不同（例如和聲）時，這裡要改成依時間找 2P 的亮區段
  tracks[0].segments.forEach((segment, n) => {
    for (const [a, b] of mergeIntervals([...(lits[0][n] ?? []), ...(lits[1][n] ?? [])])) {
      const points = duetPoints(tracks, lits, breathLogs, segment, a, b, config);
      if (points.length < 3) continue; // 中間沒有骨架點：沒有面積，不畫
      for (let i = 0; i + 1 < points.length; i++) {
        const left = points[i];
        const right = points[i + 1];
        const key = i === 0 ? right.base : left.base; // 和 growth.js 一樣：第一格用右邊的點決定顏色
        const mid = (left.base + right.base) / 2;
        const lit1 = litIntervalAt(lits[0], mid) !== null;
        const lit2 = litIntervalAt(lits[1], mid) !== null;
        if (!lit1 && !lit2) continue; // 兩人都沒吹對：留下灰線
        // 某位玩家（0 ＝ 1P、1 ＝ 2P）在這一格的顏色：和遊戲中同一個雜湊，所以作品和遊戲中的顏色一樣
        const colorOf = player => config.blockColors[player][Math.floor(hash01(player, toMs(key), 3) * config.blockColors[player].length)];
        const colors = touchingAt(mid, tracks, lits, config)
          ? { top: colorOf(0), core: coopColor(key, config), bottom: colorOf(1) }
          : { top: colorOf(lit1 ? 0 : 1) };
        triangles.push(...cellTriangles(left, right, colors, config));
      }
    }
  });
  return triangles;
}

/** 把亮區段接起來：重疊或相接的合併成一段，依時間排序 */
function mergeIntervals(intervals) {
  const merged = [];
  for (const [a, b] of [...intervals].sort((x, y) => x[0] - y[0])) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1] + 1e-9) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return merged;
}

/** 合奏作品一段 [a, b] 的骨架點（規則和 growth.js 的 skeletonPoints 一樣，只是格子用 artStep、上下半寬分開算） */
function duetPoints(tracks, lits, breathLogs, segment, a, b, config) {
  const step = config.artStep;
  const bases = cornerTimes(segment);
  for (let k = Math.ceil(a / step); k * step < b; k++) bases.push(k * step);
  const inner = bases
    .filter(time => time > a + 1e-6 && time < b - 1e-6)
    .sort((x, y) => x - y)
    .filter((time, i, list) => i === 0 || time - list[i - 1] >= 1e-6);

  const points = [{ base: a, up: 0, down: 0 }];
  for (const base of inner) {
    const ease = Math.min(1, (base - a) / step, (b - base) / step); // 兩端收細（距離用作品的格子）
    const bulge = touchingAt(base, tracks, lits, config) ? config.fusionBulge : 1;
    const ms = toMs(base);
    const tick = Math.floor(base / config.blockStep + 1e-9); // 吹氣紀錄用遊戲的刻度（+ 1e-9：浮點誤差）
    // owner：這半邊用誰的吹氣（上半預設 1P、下半預設 2P；那人這時沒吹對就借另一人的）
    const half = (owner, salt) => breathWidth(breathLogs[owner].get(tick), config) * ease * bulge * config.artWidthScale
      * (1 + config.blockJitter * (2 * hash01(owner, ms, salt) - 1));
    const upOwner = litIntervalAt(lits[0], base) ? 0 : 1;
    const downOwner = litIntervalAt(lits[1], base) ? 1 : 0;
    points.push({ base, up: half(upOwner, 0), down: half(downOwner, 1) });
  }
  points.push({ base: b, up: 0, down: 0 });

  // 時間錯開（上下一起，尖端不移），用 1P 的雜湊；位置用 1P 的曲線
  const last = segment.end - 1e-6;
  return points.map((p, i) => {
    let time = p.base;
    if (i > 0 && i < points.length - 1) {
      const gap = Math.min(p.base - points[i - 1].base, points[i + 1].base - p.base);
      time += config.blockShift * (2 * hash01(0, toMs(p.base), 2) - 1) * gap;
    }
    return { base: p.base, time, pitch: sampleTrack(tracks[0], Math.min(time, last)), up: p.up, down: p.down };
  });
}
