// 攝影機預覽：畫面下方中間的小視窗，讓玩家看自己有沒有站好、手有沒有被偵測到。
//
// 內容（全部是左右翻轉後、像照鏡子的樣子）：攝影機畫面、1P／2P 分界線、作用範圍上下緣、
// 偵測到的手（玩家顏色：捏住實心、放開空心；沒被選中的手是小灰點）、每位玩家的狀態、偵測速度。
//
// 預覽有自己的 <canvas> 和自己的繪圖迴圈，不經過 game.js，所以開始、遊戲中、結算畫面都看得到。
// 這個檔案只能在瀏覽器裡驗證，沒有自動測試。

import { COLORS } from './render.js';

const STATUS_TEXT = { waiting: '等待中', pinch: '捏住', open: '放開', lost: '找不到手' };
const WIDTH = 240; // 預覽寬度（CSS 像素），高度依攝影機比例
const FONT = '"PingFang TC", "Microsoft JhengHei", sans-serif';

export class Preview {
  /**
   * @param canvas  預覽用的 <canvas>（index.html 的 #preview）
   * @param tracker HandTracker：要用它的 video、hands、status
   * @param inputs  [GestureInput, GestureInput]：要用它們的 status
   * @param config  設定（CONFIG）
   */
  constructor({ canvas, tracker, inputs, config }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.tracker = tracker;
    this.inputs = inputs;
    this.config = config;
    this.running = false;
    this.draw = this.draw.bind(this); // requestAnimationFrame 呼叫時 this 才會指向這個物件
  }

  show() {
    this.canvas.hidden = false;
    document.body.classList.add('with-preview'); // index.html 依這個 class 讓開始／結算畫面留出預覽的位置
    if (!this.running) {
      this.running = true;
      requestAnimationFrame(this.draw);
    }
  }

  hide() {
    this.canvas.hidden = true;
    document.body.classList.remove('with-preview');
    this.running = false;
  }

  /** 依攝影機比例調整畫布大小；高解析度螢幕放大實際像素（同 main.js 的 resize） */
  resize() {
    const video = this.tracker.video;
    const aspect = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 4 / 3;
    const w = WIDTH;
    const h = Math.round(WIDTH / aspect);
    const dpr = window.devicePixelRatio || 1;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h };
  }

  draw() {
    if (!this.running) return;
    const { ctx, config, tracker } = this;
    const { w, h } = this.resize();
    const { status, video } = tracker;

    // 背景與攝影機畫面（左右翻轉）
    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(0, 0, w, h);
    if (status.state === 'ready' && video.readyState >= 2) {
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.globalAlpha = 0.85;
      ctx.drawImage(video, 0, 0, w, h);
      ctx.restore();
    }

    // 分界線（實線）、作用範圍上下緣（虛線）
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([]);
    line(ctx, config.gestureBoundary * w, 0, config.gestureBoundary * w, h);
    ctx.setLineDash([4, 4]);
    line(ctx, 0, config.gestureRangeTop * h, w, config.gestureRangeTop * h);
    line(ctx, 0, config.gestureRangeBottom * h, w, config.gestureRangeBottom * h);
    ctx.setLineDash([]);

    // 偵測到的手
    for (const hand of tracker.hands) {
      const x = hand.x * w;
      const y = hand.y * h;
      ctx.beginPath();
      if (hand.owner === null) {
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.fill();
        continue;
      }
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = COLORS.player[hand.owner];
      ctx.stroke();
      if (this.inputs[hand.owner].status === 'pinch') {
        ctx.fillStyle = COLORS.player[hand.owner];
        ctx.fill();
      }
    }

    // 文字：上方是兩位玩家的狀態，下方是偵測數字或錯誤
    ctx.font = `600 12px ${FONT}`;
    ctx.textBaseline = 'top';
    this.inputs.forEach((input, i) => {
      ctx.textAlign = i === 0 ? 'left' : 'right';
      label(ctx, `${i + 1}P ${STATUS_TEXT[input.status]}`, i === 0 ? 6 : w - 6, 6, COLORS.player[i]);
    });
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    label(ctx, statusLine(status), 6, h - 6, status.error ? '#FF6B4A' : '#FFFFFF');

    requestAnimationFrame(this.draw);
  }
}

/** 底部那一行：載入中、錯誤、或「GPU・30 次/秒・偵測 12 ms・延遲 45 ms」 */
function statusLine(status) {
  if (status.state === 'loading') return '載入中…';
  if (status.error) return status.error;
  if (status.state !== 'ready') return '攝影機未開啟';
  let text = `${status.delegate}・${status.detectsPerSecond} 次/秒・偵測 ${Math.round(status.detectMs)} ms`;
  if (status.latencyMs !== null) text += `・延遲 ${Math.round(status.latencyMs)} ms`;
  return text;
}

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/** 有深色底的文字，疊在攝影機畫面上也看得清楚 */
function label(ctx, text, x, y, color) {
  const width = ctx.measureText(text).width;
  const left = ctx.textAlign === 'right' ? x - width : x;
  const top = ctx.textBaseline === 'bottom' ? y - 14 : y;
  ctx.fillStyle = 'rgba(27,24,48,0.75)';
  ctx.fillRect(left - 3, top - 1, width + 6, 16);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}
