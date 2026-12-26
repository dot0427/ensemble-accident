// 吹氣的「純計算」：音量換 dB、底噪、門檻、吹氣值、分配 1P／2P 時判斷哪一支在吹、存檔格式。
// 這裡不碰瀏覽器 API（麥克風、Web Audio、localStorage 都由呼叫的人傳進來），所以可以在 Node 測試。
// 設計見 docs/superpowers/specs/2026-12-23-mic-breath-design.md

/** 一段波形的音量（dB）：先算 RMS（均方根），再 20·log10。完全安靜（rms 0）時回傳 -100 */
export function rmsDb(samples) {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  const rms = Math.sqrt(sum / samples.length);
  return rms > 0 ? 20 * Math.log10(rms) : -100;
}

/**
 * 百分位數（nearest-rank）：由小到大排序後，取第 ceil(p·n) 個。不改動傳入的陣列。
 * 例：1～100 的第 90 百分位是 90
 */
export function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  // 減一點點再無條件進位：避免 0.9 × 100 這種浮點數算成 90.00000000000001 而多進一格
  const index = Math.max(0, Math.ceil(p * sorted.length - 1e-9) - 1);
  return sorted[index];
}

/**
 * 底噪：安靜期間每一幀的音量取第 90 百分位。
 * 取平均的話，偶爾的小聲響會讓門檻太低；取最大值的話，一聲咳嗽就把門檻拉太高。
 */
export function floorFromLevels(levels) {
  return percentile(levels, 0.9);
}

/** 門檻 ＝ 底噪 ＋ micThresholdMargin，但不低於 micMinThreshold（裝置幾乎完全安靜時，門檻不會低到任何雜訊都算） */
export function thresholdFromFloor(floorDb, config) {
  return Math.max(floorDb + config.micThresholdMargin, config.micMinThreshold);
}

/**
 * 音量換成吹氣值 0–100：剛好在門檻時是 50，每高 1 dB 加 micBreathScale。
 * 判定用的 breathThreshold 是 50，所以「超過門檻」就等於判定的「有吹氣」。
 */
export function breathFromDb(db, thresholdDb, config) {
  const breath = 50 + (db - thresholdDb) * config.micBreathScale;
  return Math.min(100, Math.max(0, breath));
}

/** 試吹的最大音量比門檻高不到 micWeakBlowMargin → 這支收音太小聲 */
export function isWeakBlow(peakDb, thresholdDb, config) {
  return peakDb - thresholdDb < config.micWeakBlowMargin;
}

/**
 * 從 enumerateDevices() 的結果挑出真正的麥克風：[{ deviceId, label }]
 * Windows Chrome 會多列 deviceId 為 default（預設）和 communications（通訊）的捷徑，
 * 它們指向某一支真的麥克風，不濾掉的話同一支會被選兩次。濾完是空的就用原清單。
 */
export function filterRealMics(devices) {
  const mics = devices
    .filter(d => d.kind === 'audioinput')
    .map(d => ({ deviceId: d.deviceId, label: d.label }));
  const real = mics.filter(d => d.deviceId !== 'default' && d.deviceId !== 'communications');
  return real.length > 0 ? real : mics;
}

/**
 * 分配 1P／2P 時判斷「現在是哪一支麥克風在被吹」。
 *
 * 每次 update：在這一刻超過自己門檻的麥克風裡，找「上升量」（音量 − 自己的底噪）最大的，叫它「領先者」。
 * 用上升量比，不直接比音量：吹 1P 的麥克風時，旁邊 2P 的也可能收到聲音，但被吹的那支上升最多。
 * 同一支連續領先 micAssignHoldSeconds 秒 → 回傳 { deviceId, peakDb }（peakDb ＝ 領先期間的最大音量）；
 * 換人或沒人超過門檻，就重新計時。
 */
export class BlowDetector {
  /**
   * @param candidates 候選麥克風 [{ deviceId, floorDb, thresholdDb }]
   * @param config     設定（CONFIG）
   */
  constructor({ candidates, config }) {
    this.candidates = candidates;
    this.config = config;
    this.leader = null; // 目前領先的 deviceId
    this.since = 0;     // 從幾秒開始領先
    this.peakDb = -100; // 領先期間的最大音量
  }

  /**
   * @param levels 這一刻每支麥克風的音量 { [deviceId]: dB }；沒有的當成 -100
   * @param tSec   現在的時間（秒）
   * @returns 找到了就回傳 { deviceId, peakDb }，還沒有就回傳 null
   */
  update(levels, tSec) {
    let best = null;
    let bestRise = -Infinity;
    for (const c of this.candidates) {
      const db = levels[c.deviceId] ?? -100;
      const rise = db - c.floorDb;
      if (db > c.thresholdDb && rise > bestRise) {
        best = c;
        bestRise = rise;
      }
    }
    if (!best) {
      this.leader = null;
      return null;
    }
    const db = levels[best.deviceId];
    if (best.deviceId !== this.leader) {
      this.leader = best.deviceId;
      this.since = tSec;
      this.peakDb = db;
    } else {
      this.peakDb = Math.max(this.peakDb, db);
    }
    // 減一點點：每 0.05 秒累加的時間有浮點誤差（0.6 − 0.3 會算成 0.29999999999999993）
    if (tSec - this.since >= this.config.micAssignHoldSeconds - 1e-9) {
      return { deviceId: this.leader, peakDb: this.peakDb };
    }
    return null;
  }
}

// ---------- 存檔（localStorage） ----------
// 形狀：{ version: 1, players: [{ deviceId, label, floorDb, thresholdDb }, { … }] }，players[0] 是 1P

export const MIC_SETUP_KEY = 'ensemble.mics';

/** 把存檔文字轉回設定；任何地方不對（壞掉的 JSON、版本不同、少一位玩家…）都回傳 null，當成沒有設定 */
export function parseMicSetup(text) {
  if (text == null) return null;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!data || data.version !== 1) return null;
  if (!Array.isArray(data.players) || data.players.length !== 2) return null;
  const valid = data.players.every(p =>
    p && typeof p.deviceId === 'string' && p.deviceId !== '' && Number.isFinite(p.thresholdDb));
  return valid ? data : null;
}

/** 讀存檔。storage 讀取丟例外（例如瀏覽器封鎖網站資料）時回傳 null，不讓程式壞掉 */
export function loadMicSetup(storage) {
  try {
    return parseMicSetup(storage.getItem(MIC_SETUP_KEY));
  } catch {
    return null;
  }
}

/** 寫存檔。成功回傳 true；storage 寫入丟例外時回傳 false（只是不會記住） */
export function saveMicSetup(storage, setup) {
  try {
    storage.setItem(MIC_SETUP_KEY, JSON.stringify(setup));
    return true;
  } catch {
    return false;
  }
}
