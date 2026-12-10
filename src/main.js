// 進入點：把頁面上的元素、輸入來源、玩家、遊戲接在一起。
// 遊戲規則不在這裡，這裡只處理「畫面切換」和「畫布大小」。

import { CONFIG } from './game/config.js';
import { TWINKLE, semitonePitches, partPitches } from './game/chart.js';
import { Player } from './game/player.js';
import { Game } from './game/game.js';
import { KeyboardInput, P1_KEYS, P2_KEYS } from './input/keyboard.js';
import { pickRoast } from './ui/roast.js';

const $ = id => document.getElementById(id);
const canvas = $('stage');

/** 鍵盤音高可以停的格子：依 config 的 keyboardStepMode 決定（見 config.js） */
function keyboardPitches(playerIndex) {
  return CONFIG.keyboardStepMode === 'song'
    ? partPitches(TWINKLE.parts[playerIndex])  // 只停在這首歌用到的音
    : semitonePitches();                        // 每個半音一格
}

// 兩位玩家：同一個類別開兩個，各自接一個鍵盤輸入來源
const players = [
  new Player(0, new KeyboardInput(P1_KEYS, { pitches: keyboardPitches(0) })),
  new Player(1, new KeyboardInput(P2_KEYS, { pitches: keyboardPitches(1) })),
];

const game = new Game({ canvas, chart: TWINKLE, config: CONFIG, players, onFinish: showResults });

// ---------- 畫布大小 ----------
// 高解析度螢幕（devicePixelRatio > 1）要把畫布的實際像素放大，畫起來才不會糊；
// 再用 setTransform 縮回來，讓 render.js 可以一律用 CSS 像素計算
function resize() {
  const dpr = window.devicePixelRatio || 1;
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  canvas.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
  game.setView(w, h);
}
resize();
window.addEventListener('resize', resize);

// ---------- 畫面切換 ----------
// 隱藏用 display: none，並讓按鈕失去焦點：
// 否則 2P 按 Enter（吹氣）時，瀏覽器會把 Enter 當成「按下正在焦點上的按鈕」，遊戲就會重開
function hide(el, button) {
  el.hidden = true;
  button.blur();
}

$('btnStart').addEventListener('click', () => {
  hide($('titleScreen'), $('btnStart'));
  game.start();
});

$('btnAgain').addEventListener('click', () => {
  hide($('resultScreen'), $('btnAgain'));
  game.start();
});

/** 歌曲結束：顯示兩位玩家的命中率和吐槽 */
function showResults(rates) {
  rates.forEach((rate, i) => {
    $(`rate${i + 1}`).textContent = Math.round(rate * 100) + '%';
    $(`roast${i + 1}`).textContent = pickRoast(rate);
  });
  $('resultScreen').hidden = false;
}
