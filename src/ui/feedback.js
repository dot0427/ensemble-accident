// 判定回饋的畫面：上方兩角的表情、判定字、Combo、命中率。
// 設計見 docs/superpowers/specs/2026-12-28-feedback-design.md「畫面」
//
// 判定本身在 src/game/grade.js 算好了，這裡只決定「怎麼呈現」：
//   FaceState：表情什麼時候換（至少停一下，避免快速閃爍）
//   wordStyle：判定字的動畫（彈出、停留、淡出）
//   cornerLayout：角落每個東西放哪裡、多大
//   drawCorner：把一位玩家的角落畫出來（render.js 的 drawFrame 每幀呼叫）
//
// 版面（使用者 2026-12-28 選的排法 A）：表情在最角落，字排在表情旁邊、往中間；2P 左右鏡像。
//   [表情] PERFECT
//          12 COMBO
//          1P 命中率 86%

import { CONFIG } from '../game/config.js';
import { GRADE } from '../game/grade.js';
import { COLORS } from './render.js';

/** 判定字的顏色（取自美術規格書第 06 節的色票） */
const GRADE_COLORS = {
  [GRADE.PERFECT]: '#EDCE70',  // 暖黃
  [GRADE.GOOD]: '#69B7A0',     // 薄荷綠
  [GRADE.BAD]: '#BD6066',      // 柔和紅
  [GRADE.MISS]: '#A9A39A',     // 灰
};

/** 判定字剛出現時放大幾倍 */
const POP_SCALE = 1.3;

/** 表情：對應表情圖由上到下的四格（一般、開心、驚訝、♪） */
export const FACE = {
  NORMAL: 'normal',
  HAPPY: 'happy',
  SURPRISED: 'surprised',
  NOTE: 'note',
};

/** 判定 → 表情（MISS 用一般臉，不誇張，避免一直嚇一跳） */
export const FACE_FOR_GRADE = {
  [GRADE.PERFECT]: FACE.HAPPY,
  [GRADE.GOOD]: FACE.NOTE,
  [GRADE.BAD]: FACE.SURPRISED,
  [GRADE.MISS]: FACE.NORMAL,
};

/**
 * 一位玩家的表情狀態。規則：
 *   - 想要的臉：還沒有判定、或最後一個判定已經過了 faceIdleAfter 秒 → 一般臉；否則照最近一次判定
 *   - 換了表情之後至少停 faceMinHold 秒才可以再換；這段時間內來的判定，時間到再換成最新的那個
 * 句子之間不會回到一般臉（同一句每 0.83 秒就有判定，換句時也只隔 1.5 秒，faceIdleAfter 是 2.5 秒）。
 */
export class FaceState {
  constructor(config = CONFIG) {
    this.config = config;
    this.reset();
  }

  /** 開新的一局：一般臉，而且下一個判定可以馬上換 */
  reset() {
    this.face = FACE.NORMAL;
    this.changedAt = -Infinity;  // 上次換臉的時間
  }

  /**
   * 每一幀呼叫一次，回傳這一幀要畫的臉。
   * @param lastGrade 玩家最近一次判定（player.lastGrade），沒有就是 null
   * @param t         歌曲時間（秒）
   */
  update(lastGrade, t) {
    const idle = !lastGrade || t - lastGrade.time >= this.config.faceIdleAfter;
    const wanted = idle ? FACE.NORMAL : FACE_FOR_GRADE[lastGrade.grade];
    if (wanted !== this.face && t - this.changedAt >= this.config.faceMinHold) {
      this.face = wanted;
      this.changedAt = t;
    }
    return this.face;
  }
}

/**
 * 判定字這一刻的樣子：剛出現從 1.3 倍縮回 1 倍（feedbackPop 秒），從出現起算停 feedbackHold 秒（包含彈出），再 feedbackFade 秒淡出，
 * 所以一個字最多顯示 feedbackHold + feedbackFade 秒。
 * 回傳 { scale, alpha }，不用畫（還沒有判定、或已經淡出完）就回傳 null。
 * 下一個判定一來，lastGrade 換成新的，動畫自然從頭開始。
 */
export function wordStyle(lastGrade, t, config = CONFIG) {
  if (!lastGrade) return null;
  const age = t - lastGrade.time;
  const { feedbackPop: pop, feedbackHold: hold, feedbackFade: fade } = config;
  if (age < 0 || age > hold + fade) return null;
  const scale = age < pop ? POP_SCALE - (POP_SCALE - 1) * (age / pop) : 1;
  const alpha = age <= hold ? 1 : 1 - (age - hold) / fade;
  return { scale, alpha };
}

/**
 * 角落的版面（單位：CSS 像素）。全部用舞台高度的比例算，跟著舞台縮放。
 * @param cells 這位玩家表情圖的四格範圍（config.characters[i].faces.cells）；沒有就用 3:2 的框
 * @returns {{
 *   scale: number,                                   表情圖的縮放（四格共用，換格時臉一樣大）
 *   faceBox: { x, y, width, height },                 表情的範圍（以最寬那格算；畫的時候底部對齊、靠外側）
 *   textX: number, align: 'left' | 'right',           字的起點和對齊（1P 靠左往右寫，2P 靠右往左寫）
 *   rows: { word, combo, rate }                        三行字各自的 { y: 上緣, size: 字的大小 }
 * }}
 */
export function cornerLayout(playerIndex, { width, height }, cells, config = CONFIG) {
  const list = cells ? Object.values(cells) : [{ w: 3, h: 2 }];
  const maxW = Math.max(...list.map(c => c.w));
  const maxH = Math.max(...list.map(c => c.h));
  const faceHeight = config.cornerFaceHeight * height;
  const scale = faceHeight / maxH;
  const faceWidth = maxW * scale;
  const margin = config.cornerMargin * height;
  const gap = config.cornerGap * height;
  const faceX = playerIndex === 0 ? margin : width - margin - faceWidth;
  const row = ({ top, size }) => ({ y: top * height, size: size * height });
  return {
    scale,
    faceBox: { x: faceX, y: margin, width: faceWidth, height: faceHeight },
    textX: playerIndex === 0 ? faceX + faceWidth + gap : faceX - gap,
    align: playerIndex === 0 ? 'left' : 'right',
    rows: { word: row(config.cornerWord), combo: row(config.cornerCombo), rate: row(config.cornerRate) },
  };
}

/** 表情：從表情圖切出這一格，底部對齊、靠外側；2P 左右翻轉（和人物一樣面向中間） */
function drawFace(ctx, character, face, playerIndex, layout) {
  const image = character?.faceImage;
  const cell = character?.faces?.[face];
  if (!image || !image.complete || !image.naturalWidth || !cell) return; // 還沒載入（或載入失敗）就先不畫
  const w = cell.w * layout.scale;
  const h = cell.h * layout.scale;
  const { x, y, width, height } = layout.faceBox;
  const top = y + height - h;
  if (playerIndex === 0) {
    ctx.drawImage(image, cell.x, cell.y, cell.w, cell.h, x, top, w, h);
  } else {
    ctx.save();
    ctx.translate(x + width, 0);  // 以表情框的右邊為軸翻轉
    ctx.scale(-1, 1);
    ctx.drawImage(image, cell.x, cell.y, cell.w, cell.h, 0, top, w, h);
    ctx.restore();
  }
}

/** 判定字和 Combo 用的英文粗體字（Arial Black） */
const DISPLAY_FONT = '"Arial Black", "PingFang TC", "Microsoft JhengHei", sans-serif';
/** 命中率用的中文字型（和開始畫面、原本角落的字一樣）：英數也用它畫，一行裡粗細才一致 */
const TEXT_FONT = '"PingFang TC", "Microsoft JhengHei", sans-serif';

/** 設定字型：粗細、大小（跟著舞台縮放的像素）、字型 */
function setFont(ctx, size, weight = 900, family = DISPLAY_FONT) {
  ctx.font = `${weight} ${size}px ${family}`;
}

/**
 * 畫一位玩家的角落：表情 → 判定字 → N COMBO（2 以上才畫）→ 命中率。
 * @param player    玩家（讀 lastGrade、combo、hitRate）
 * @param track     這位玩家的題目曲線（算命中率）
 * @param face      這一幀的表情（FaceState.update 的結果）
 * @param character game.setCharacters 的這一筆（faceImage、faces），可以是 undefined
 */
export function drawCorner(ctx, { player, playerIndex, track, face, character, t, view, config = CONFIG }) {
  const layout = cornerLayout(playerIndex, view, character?.faces, config);
  drawFace(ctx, character, face, playerIndex, layout);

  const { textX, align, rows } = layout;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';

  // 判定字：深色描邊＋顏色，以字的起點為中心縮放（彈出），淡出時變透明
  const style = wordStyle(player.lastGrade, t, config);
  if (style) {
    const { y, size } = rows.word;
    const text = player.lastGrade.grade.toUpperCase();
    ctx.save();
    ctx.globalAlpha = style.alpha;
    ctx.translate(textX, y + size / 2);
    ctx.scale(style.scale, style.scale);
    setFont(ctx, size);
    ctx.lineJoin = 'round';
    ctx.lineWidth = size * 0.12;
    ctx.strokeStyle = COLORS.ink;
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = GRADE_COLORS[player.lastGrade.grade];
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  // Combo：2 以上才顯示，歸零時這行就消失
  if (player.combo >= 2) {
    const { y, size } = rows.combo;
    setFont(ctx, size);
    ctx.fillStyle = COLORS.player[playerIndex];
    ctx.fillText(`${player.combo} COMBO`, textX, y + size / 2);
  }

  // 命中率（原本在角落的那行字，縮小放到第三行）
  const { y, size } = rows.rate;
  setFont(ctx, size, 600, TEXT_FONT);
  ctx.fillStyle = COLORS.mute;
  ctx.fillText(`${playerIndex + 1}P　命中率 ${Math.round(player.hitRate(track) * 100)}%`, textX, y + size / 2);
}
