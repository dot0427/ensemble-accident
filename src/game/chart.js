// 譜面：歌曲的音符資料，以及「拍 → 秒」「MIDI 音高 → 0–1」的換算。
//
// 譜面格式：{ title, bpm, parts: [1P 的音符陣列, 2P 的音符陣列] }
// 音符格式：{ start: 第幾拍開始, length: 長幾拍, midi: MIDI 音高（60 = 中央 C）}
// 換歌只要照這個格式做一份新的譜面物件。

import { CONFIG } from './config.js';

// 四分音符只佔 0.8 拍，留 0.2 拍空隙：這段空隙現在是兩個音之間的滑音（見 track.js）
// 二分音符（每句最後一個音）只吹 1 拍，後面空 1 拍當休止：讓玩家換氣，畫面上也看得到曲線斷開
// （設計見 docs/superpowers/specs/2026-12-27-visual-skeleton-design.md「譜面」）
const Q = 0.8;
const H = 1;
const C = 60, D = 62, E = 64, F = 65, G = 67, A = 69;

/**
 * 把一小段旋律換成音符陣列。
 * @param {number} startBeat 這一段從第幾拍開始
 * @param {Array<[number, number]>} items 每個元素是 [MIDI 音高, 佔幾拍]
 */
function phrase(startBeat, items) {
  const notes = [];
  let beat = startBeat;
  for (const [midi, beats] of items) {
    notes.push({ start: beat, length: beats === 2 ? H : Q, midi });
    beat += beats;
  }
  return notes;
}

// 《小星星》C 大調，每段 8 拍：一閃一閃亮晶晶／滿天都是小星星／掛在天上放光明／好像許多小眼睛／一閃一閃亮晶晶／滿天都是小星星
const twinkleNotes = [
  ...phrase(0,  [[C, 1], [C, 1], [G, 1], [G, 1], [A, 1], [A, 1], [G, 2]]),
  ...phrase(8,  [[F, 1], [F, 1], [E, 1], [E, 1], [D, 1], [D, 1], [C, 2]]),
  ...phrase(16, [[G, 1], [G, 1], [F, 1], [F, 1], [E, 1], [E, 1], [D, 2]]),
  ...phrase(24, [[G, 1], [G, 1], [F, 1], [F, 1], [E, 1], [E, 1], [D, 2]]),
  ...phrase(32, [[C, 1], [C, 1], [G, 1], [G, 1], [A, 1], [A, 1], [G, 2]]),
  ...phrase(40, [[F, 1], [F, 1], [E, 1], [E, 1], [D, 1], [D, 1], [C, 2]]),
];

export const TWINKLE = {
  title: '小星星',
  bpm: 72, // 美術規格書建議 60–75 BPM：慢一點，曲線比較平緩
  // 兩位玩家目前演奏同一段旋律（各自一份複本，之後可以換成不同聲部）
  parts: [twinkleNotes, twinkleNotes.map(n => ({ ...n }))],
};

/** 拍數換成秒數 */
export function beatsToSeconds(beats, bpm) {
  return beats * 60 / bpm;
}

/** MIDI 音高換成遊戲用的 pitch（0–1）。超出範圍不裁切，讓呼叫的人自己決定怎麼處理 */
export function midiToPitch(midi, low = CONFIG.midiLow, high = CONFIG.midiHigh) {
  return (midi - low) / (high - low);
}

/**
 * 把一個聲部的音符換成以「秒」為單位，方便判定和畫圖。
 * @returns {Array<{ start: number, end: number, pitch: number, midi: number }>} 依開始時間排序
 */
export function buildTimedNotes(part, bpm) {
  return part
    .map(n => ({
      start: beatsToSeconds(n.start, bpm),
      end: beatsToSeconds(n.start + n.length, bpm),
      pitch: midiToPitch(n.midi),
      midi: n.midi,
    }))
    .sort((a, b) => a.start - b.start);
}

/** 歌曲長度（秒）＝最後一個音符的結尾 */
export function songDuration(timedNotes) {
  return timedNotes.reduce((max, n) => Math.max(max, n.end), 0);
}

/**
 * 鍵盤用的「格子」：音高範圍內每個半音一格（MIDI midiLow 到 midiHigh）。
 * 用 midiToPitch 算，和音符的 pitch 用同一個公式，停在格子上時就會和音符「剛好相等」。
 */
export function semitonePitches(low = CONFIG.midiLow, high = CONFIG.midiHigh) {
  const result = [];
  for (let midi = low; midi <= high; midi++) result.push(midiToPitch(midi, low, high));
  return result;
}

/** 鍵盤用的「格子」：只放這個聲部有用到的音高（由低到高、不重複）。小星星是 Do Re Mi Fa Sol La */
export function partPitches(part) {
  const midis = [...new Set(part.map(n => n.midi))].sort((a, b) => a - b);
  return midis.map(m => midiToPitch(m));
}
