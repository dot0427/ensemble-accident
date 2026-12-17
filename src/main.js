// 進入點：把頁面上的元素、輸入來源、玩家、遊戲接在一起。
// 遊戲規則不在這裡，這裡只處理「畫面切換」「畫布大小」和「音高用手勢還是鍵盤」。

import { CONFIG } from './game/config.js';
import { TWINKLE, semitonePitches, partPitches } from './game/chart.js';
import { Player } from './game/player.js';
import { Game } from './game/game.js';
import { KeyboardInput, P1_KEYS, P2_KEYS } from './input/keyboard.js';
import { GestureInput } from './input/gesture.js';
import { CombinedInput } from './input/combine.js';
import { HandTracker } from './input/handTracker.js';
import { Preview } from './ui/preview.js';
import { pickRoast } from './ui/roast.js';

const $ = id => document.getElementById(id);
const canvas = $('stage');
const CAMERA_KEY = 'ensemble.cameraId'; // localStorage：記住上次選的攝影機

/** 鍵盤音高可以停的格子：依 config 的 keyboardStepMode 決定（見 config.js） */
function keyboardPitches(playerIndex) {
  return CONFIG.keyboardStepMode === 'song'
    ? partPitches(TWINKLE.parts[playerIndex])  // 只停在這首歌用到的音
    : semitonePitches();                        // 每個半音一格
}

// ---------- 輸入來源 ----------
// 每位玩家準備三個輸入來源，用 setMode() 決定玩家接哪一個：
//   鍵盤模式：keyboards[i]（音高和吹氣都用鍵盤）
//   手勢模式：combined[i] ＝ 吹氣用 keyboards[i]、音高用 gestures[i]
const keyboards = [
  new KeyboardInput(P1_KEYS, { pitches: keyboardPitches(0) }),
  new KeyboardInput(P2_KEYS, { pitches: keyboardPitches(1) }),
];
const gestures = [new GestureInput({ config: CONFIG }), new GestureInput({ config: CONFIG })];
const combined = [0, 1].map(i => new CombinedInput({ breathFrom: keyboards[i], pitchFrom: gestures[i] }));

// 兩位玩家：同一個類別開兩個
const players = [new Player(0, keyboards[0]), new Player(1, keyboards[1])];

const game = new Game({ canvas, chart: TWINKLE, config: CONFIG, players, onFinish: showResults });

const tracker = new HandTracker({ inputs: gestures, config: CONFIG, onError: onGestureError, onChange: showGestureStatus });
const preview = new Preview({ canvas: $('preview'), tracker, inputs: gestures, config: CONFIG });
// 開發用：在 Console 可以用 __tracker 檢查狀態、模擬攝影機中斷（見實作計畫的瀏覽器驗證）
window.__tracker = tracker;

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

// ---------- 音高：手勢或鍵盤 ----------

let mode = 'keyboard';

/** 切換音高來源（開始畫面的選項、手勢失敗時都會呼叫） */
function setMode(newMode) {
  mode = newMode;
  players.forEach((player, i) => player.setInput(mode === 'gesture' ? combined[i] : keyboards[i]));
  document.querySelector(`[name=pitchMode][value=${mode}]`).checked = true;
  document.querySelectorAll('.help-gesture').forEach(el => { el.hidden = mode !== 'gesture'; });
  document.querySelectorAll('.help-keyboard').forEach(el => { el.hidden = mode !== 'keyboard'; });
  if (mode === 'gesture') {
    tracker.start(localStorage.getItem(CAMERA_KEY) || undefined);
    preview.show();
  } else {
    tracker.stop(); // 切回鍵盤就關攝影機
    preview.hide();
    $('cameraSelect').hidden = true;
    $('gestureStatus').textContent = ''; // 手勢失敗時，onGestureError 會在這之後寫上原因
  }
  showGestureStatus();
}

document.querySelectorAll('[name=pitchMode]').forEach(radio => {
  radio.addEventListener('change', () => setMode(radio.value));
});

/** 開始畫面的狀態文字（手勢模式才顯示） */
function showGestureStatus() {
  const el = $('gestureStatus');
  if (mode !== 'gesture') return; // 鍵盤模式保留原本的文字（例如「手勢失敗，已改用鍵盤」）
  const { state, delegate, error } = tracker.status;
  if (state === 'loading') el.textContent = '手勢：載入中…（可以先按開始）';
  else if (state === 'ready' && error) el.textContent = `手勢：準備好了（${delegate}），但偵測出錯：${error}`;
  else if (state === 'ready') el.textContent = `手勢：準備好了（${delegate}）`;
  else if (state === 'error') el.textContent = `手勢：失敗：${error}`;
  else el.textContent = '';
  if (state === 'ready') refreshCameraList();
}

/**
 * 手勢失敗（權限被拒、找不到攝影機、模型載入失敗、攝影機中斷）：自動改用鍵盤，這一局繼續。
 * 開始畫面還在的話，在狀態列說明；已經在遊戲中或結算畫面，就在畫面上方跳出提示。
 */
function onGestureError(message) {
  const text = `手勢失敗，已改用鍵盤：${message}`;
  setMode('keyboard');
  $('gestureStatus').textContent = text;
  if ($('titleScreen').hidden) showToast(text);
}

let toastTimer = null;
function showToast(text) {
  const toast = $('toast');
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3000);
}

// ---------- 攝影機選單 ----------
// 有兩支以上攝影機才顯示（例如筆電內建＋外接 webcam），選了就換，並記住選擇。
// 拿到攝影機權限之後才看得到名稱，所以每次手勢準備好都重新列一次。

async function refreshCameraList() {
  const select = $('cameraSelect');
  const cameras = await HandTracker.listCameras();
  if (mode !== 'gesture' || cameras.length < 2) {
    select.hidden = true;
    return;
  }
  const current = tracker.status.deviceId;
  select.replaceChildren(...cameras.map((camera, i) => {
    const option = document.createElement('option');
    option.value = camera.deviceId;
    option.textContent = camera.label || `攝影機 ${i + 1}`;
    option.selected = camera.deviceId === current;
    return option;
  }));
  select.hidden = false;
}

$('cameraSelect').addEventListener('change', event => {
  const deviceId = event.target.value;
  localStorage.setItem(CAMERA_KEY, deviceId);
  tracker.switchCamera(deviceId);
});

// ---------- 畫面切換 ----------
// 隱藏用 display: none，並讓目前有焦點的元素（按鈕、選項、選單）失去焦點：
// 否則 2P 按 Enter（吹氣）會按到按鈕而重開遊戲，按 ↑／↓ 會改到選項或換攝影機
function hide(el) {
  el.hidden = true;
  document.activeElement?.blur();
}

$('btnStart').addEventListener('click', () => {
  hide($('titleScreen'));
  game.start();
});

$('btnAgain').addEventListener('click', () => {
  hide($('resultScreen'));
  game.start();
});

// 回開始畫面：可以重新選音高用手勢或鍵盤（不用重新整理頁面）
$('btnTitle').addEventListener('click', () => {
  hide($('resultScreen'));
  $('titleScreen').hidden = false;
});

/** 歌曲結束：顯示兩位玩家的命中率和吐槽 */
function showResults(rates) {
  rates.forEach((rate, i) => {
    $(`rate${i + 1}`).textContent = Math.round(rate * 100) + '%';
    $(`roast${i + 1}`).textContent = pickRoast(rate);
  });
  $('resultScreen').hidden = false;
}

// 預設用手勢（失敗會自動退回鍵盤）
setMode('gesture');
