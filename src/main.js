// 進入點：把頁面上的元素、輸入來源、玩家、遊戲接在一起。
// 遊戲規則不在這裡，這裡只處理「畫面切換」「畫布大小」「音高用手勢還是鍵盤」「吹氣用麥克風還是鍵盤」。

import { CONFIG } from './game/config.js';
import { TWINKLE, semitonePitches, partPitches } from './game/chart.js';
import { Player } from './game/player.js';
import { Game } from './game/game.js';
import { KeyboardInput, P1_KEYS, P2_KEYS } from './input/keyboard.js';
import { GestureInput } from './input/gesture.js';
import { pickInput } from './input/combine.js';
import { HandTracker } from './input/handTracker.js';
import { MicInput, MicManager } from './input/mic.js';
import { loadMicSetup, saveMicSetup } from './input/breath.js';
import { Preview } from './ui/preview.js';
import { MicSetupScreen } from './ui/micSetupScreen.js';
import { pickRoast } from './ui/roast.js';
import { fitStage } from './ui/layout.js';
import { drawDuetArt } from './ui/render.js';
import { AudioEngine } from './audio/engine.js';

const $ = id => document.getElementById(id);
const canvas = $('stage');
const CAMERA_KEY = 'ensemble.cameraId'; // localStorage：記住上次選的攝影機

/**
 * 攝影機選擇和麥克風設定存在 localStorage。瀏覽器封鎖網站資料時，光是讀 window.localStorage 就會丟例外，
 * 這時改用一個「什麼都不記」的替代品：讀到的永遠是沒有設定，寫入時丟例外（saveMicSetup 會回傳 false）。
 */
function safeStorage() {
  try {
    const storage = window.localStorage;
    storage.getItem('ensemble.test');
    return storage;
  } catch {
    return { getItem: () => null, setItem: () => { throw new Error('瀏覽器不允許儲存'); } };
  }
}
const storage = safeStorage();

/** 鍵盤音高可以停的格子：依 config 的 keyboardStepMode 決定（見 config.js） */
function keyboardPitches(playerIndex) {
  return CONFIG.keyboardStepMode === 'song'
    ? partPitches(TWINKLE.parts[playerIndex])  // 只停在這首歌用到的音
    : semitonePitches();                        // 每個半音一格
}

// ---------- 輸入來源 ----------
// 每位玩家準備三個輸入來源：鍵盤、手勢、麥克風。
// 吹氣用什麼（breathMode）、音高用什麼（pitchMode）由開始畫面選，applyInputs() 用 pickInput 組合起來（見 combine.js）
const keyboards = [
  new KeyboardInput(P1_KEYS, { pitches: keyboardPitches(0) }),
  new KeyboardInput(P2_KEYS, { pitches: keyboardPitches(1) }),
];
const gestures = [new GestureInput({ config: CONFIG }), new GestureInput({ config: CONFIG })];
const mics = [new MicInput({ config: CONFIG }), new MicInput({ config: CONFIG })];

// 兩位玩家：同一個類別開兩個
const players = [new Player(0, keyboards[0]), new Player(1, keyboards[1])];

// 聲音總管：頁面打開就開始載入伴奏（解碼不需要等使用者點擊），按開始時通常已經好了
const audio = new AudioEngine();
audio.load();
window.__audio = audio; // 方便在 Console 檢查聲音（例如 __audio.buffer、__audio.voices）
const game = new Game({ canvas, chart: TWINKLE, config: CONFIG, players, onFinish: showResults, audio });

// 人物圖：照 config 的 characters 載入（路徑相對於 index.html）。
// 不用等載入完成：render.js 每幀檢查圖片好了沒，還沒好就先不畫人物，遊戲照常進行
// 表情圖（直排四格）也一起載入，角落的判定回饋用（見 src/ui/feedback.js）
game.setCharacters(CONFIG.characters.map(({ src, outlet, mirror, faces }) => {
  const image = new Image();
  image.onerror = () => console.warn('人物圖載入失敗：' + src);
  image.src = src;
  const faceImage = new Image();
  faceImage.onerror = () => console.warn('表情圖載入失敗：' + faces.src);
  faceImage.src = faces.src;
  return { image, outlet, mirror, faceImage, faces: faces.cells };
}));

const tracker = new HandTracker({ inputs: gestures, config: CONFIG, onError: onGestureError, onChange: showGestureStatus });
const preview = new Preview({ canvas: $('preview'), tracker, inputs: gestures, config: CONFIG });
const micManager = new MicManager({ inputs: mics, config: CONFIG, onError: onMicError, onChange: showMicStatus });
const micSetup = new MicSetupScreen({
  root: $('micSetupScreen'), onDone: onMicSetupDone, onCancel: closeMicSetup,
  onSoundTest: () => audio.playTest(),
});
// 開發用：在 Console 可以用 __tracker、__mics 檢查狀態、模擬攝影機中斷（見實作計畫的瀏覽器驗證）
window.__tracker = tracker;
window.__mics = micManager;

// ---------- 畫布大小 ----------
// 畫布是固定 16:9 的舞台：在視窗裡放得下的最大 16:9 長方形，置中（fitStage，見 layout.js）。
// 視窗比例不同時，多出來的地方露出 body 的底色（和畫布底色一樣），畫面不會被拉伸。
// 高解析度螢幕（devicePixelRatio > 1）要把畫布的實際像素放大，畫起來才不會糊；
// 再用 setTransform 縮回來，讓 render.js 可以一律用 CSS 像素計算
function resize() {
  const dpr = window.devicePixelRatio || 1;
  const stage = fitStage(window.innerWidth, window.innerHeight);
  canvas.width = Math.round(stage.width * dpr);
  canvas.height = Math.round(stage.height * dpr);
  canvas.style.left = stage.x + 'px';
  canvas.style.top = stage.y + 'px';
  canvas.style.width = stage.width + 'px';
  canvas.style.height = stage.height + 'px';
  canvas.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
  game.setView(stage.width, stage.height);
}
resize();
window.addEventListener('resize', resize);

// ---------- 輸入組合 ----------

let mode = 'keyboard';         // 音高：'gesture' 或 'keyboard'
let breathMode = 'keyboard';   // 吹氣：'mic' 或 'keyboard'

/** 依目前的 breathMode、mode 換掉兩位玩家的輸入來源 */
function applyInputs() {
  players.forEach((player, i) => player.setInput(pickInput({
    breathMode, pitchMode: mode, keyboard: keyboards[i], gesture: gestures[i], mic: mics[i],
  })));
}

// ---------- 音高：手勢或鍵盤 ----------

/** 切換音高來源（開始畫面的選項、手勢失敗時都會呼叫） */
function setMode(newMode) {
  mode = newMode;
  applyInputs();
  document.querySelector(`[name=pitchMode][value=${mode}]`).checked = true;
  document.querySelectorAll('.help-gesture').forEach(el => { el.hidden = mode !== 'gesture'; });
  document.querySelectorAll('.help-keyboard').forEach(el => { el.hidden = mode !== 'keyboard'; });
  if (mode === 'gesture') {
    tracker.start(storage.getItem(CAMERA_KEY) || undefined);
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
  try {
    storage.setItem(CAMERA_KEY, deviceId);
  } catch {
    // 瀏覽器不允許儲存：這次照樣換攝影機，只是下次不會記住
  }
  tracker.switchCamera(deviceId);
});

// ---------- 吹氣：麥克風或鍵盤 ----------

let micNotSaved = false; // 設定完成但瀏覽器不允許儲存：狀態文字要提醒「重新整理後要再設定一次」

/**
 * 切換吹氣來源（開始畫面的選項、設定完成、麥克風失敗時都會呼叫）。
 * @param setup 選麥克風時用哪一組設定；不給就讀存檔。沒有存檔 → 吹氣維持鍵盤，打開設定畫面
 */
function setBreathMode(newMode, setup = null) {
  if (newMode === 'mic') {
    setup = setup ?? loadMicSetup(storage);
    if (!setup) {
      setBreathMode('keyboard');
      openMicSetup();
      return;
    }
  }
  breathMode = newMode;
  applyInputs();
  document.querySelector(`[name=breathMode][value=${breathMode}]`).checked = true;
  document.querySelectorAll('.help-breath-mic').forEach(el => { el.hidden = breathMode !== 'mic'; });
  document.querySelectorAll('.help-breath-keyboard').forEach(el => { el.hidden = breathMode !== 'keyboard'; });
  $('titleHint').textContent = breathMode === 'mic'
    ? '對著麥克風吹氣，並讓圓點落在音符條裡，音符才會亮。'
    : '按住吹氣鍵，並讓圓點落在音符條裡，音符才會亮。';
  if (breathMode === 'mic') {
    micManager.start(setup);
  } else {
    micManager.stop(); // 切回鍵盤就關麥克風
    $('micStatus').textContent = ''; // 麥克風失敗時，onMicError 會在這之後寫上原因
  }
}

document.querySelectorAll('[name=breathMode]').forEach(radio => {
  radio.addEventListener('change', () => setBreathMode(radio.value));
});

/** 開始畫面的麥克風狀態文字（麥克風模式才顯示；失敗的文字由 onMicError 寫） */
function showMicStatus() {
  if (breathMode !== 'mic') return;
  const { state, labels } = micManager.status;
  const el = $('micStatus');
  if (state === 'loading') el.textContent = '麥克風：開啟中…';
  else if (state === 'ready') {
    el.textContent = `麥克風：準備好了（1P：${labels[0]}、2P：${labels[1]}）`
      + (micNotSaved ? '。瀏覽器不允許儲存，重新整理後要再設定一次' : '');
  }
}

/**
 * 麥克風失敗（權限被拒、存的麥克風打不開、兩支是同一支、遊戲中被拔掉）：
 * 兩位玩家的吹氣都改用鍵盤，這一局繼續。說明方式跟手勢失敗一樣。
 */
function onMicError(message) {
  const text = `麥克風失敗，已改用鍵盤：${message}`;
  setBreathMode('keyboard');
  $('micStatus').textContent = text;
  if ($('titleScreen').hidden) showToast(text);
}

// ---------- 麥克風設定畫面 ----------

// 設定畫面開著時，下面的開始畫面設成 inert（不能點、不能用 Tab 或方向鍵選到），
// 避免空白鍵／Enter／方向鍵在看不到的地方按到「開始」或改到選項
function openMicSetup() {
  $('titleScreen').inert = true;
  micSetup.open();
}

function closeMicSetup() {
  micSetup.close();
  $('titleScreen').inert = false;
  hide($('micSetupScreen'));
}

/** 設定完成：存檔，關掉設定畫面（它開的麥克風也會關掉），再用這組設定重新開兩支麥克風 */
function onMicSetupDone(setup) {
  micNotSaved = !saveMicSetup(storage, setup);
  closeMicSetup();
  setBreathMode('mic', setup);
}

$('btnMicSetup').addEventListener('click', openMicSetup);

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

/** 結算：每位玩家的命中率、吐槽（只看命中率），以及最高 Combo 和四種判定各幾個 */
function showResults(results) {
  results.forEach(({ rate, maxCombo, counts }, i) => {
    $(`rate${i + 1}`).textContent = Math.round(rate * 100) + '%';
    $(`roast${i + 1}`).textContent = pickRoast(rate);
    $(`stats${i + 1}`).textContent = `最高 Combo ${maxCombo}\n`
      + `PERFECT ${counts.perfect} · GOOD ${counts.good}\nBAD ${counts.bad} · MISS ${counts.miss}`;  // 分兩行，卡片窄時才不會斷在奇怪的地方
  });
  $('resultScreen').hidden = false; // 先顯示，畫布才量得到大小
  drawResultArt();
}

/**
 * 結算的合奏作品：照畫布顯示出來的大小（CSS 像素）× devicePixelRatio 設定實際像素，高解析度螢幕才不會糊。
 * 只在結算時畫一次；結算畫面開著時改視窗大小不會重畫（畫布會被瀏覽器拉伸，有點糊但不會變形）
 */
function drawResultArt() {
  const art = $('duetArt');
  const width = art.clientWidth;
  const height = art.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  art.width = Math.round(width * dpr);
  art.height = Math.round(height * dpr);
  const ctx = art.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); // 之後一律用 CSS 像素畫
  drawDuetArt(ctx, { width, height }, { tracks: game.tracksByPlayer, players, config: CONFIG });
}

// 預設：音高用手勢（失敗會自動退回鍵盤）；吹氣有存過麥克風設定就用麥克風，沒有就用鍵盤（不自動跳出設定畫面）
setMode('gesture');
setBreathMode(loadMicSetup(storage) ? 'mic' : 'keyboard');
