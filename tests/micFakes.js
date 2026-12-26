// 麥克風測試共用的假物件（tests/mic.test.js、tests/micSetup.test.js 都用）。
// 這個檔名沒有 .test，node --test 不會把它當成測試檔執行。

/** 可以由測試決定何時完成的 Promise */
export function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

/** 假的麥克風軌道：記錄有沒有被關掉、可以手動觸發 ended、getSettings 回傳「實際的」deviceId */
export function fakeTrack(actualId) {
  return {
    stopped: false,
    listeners: {},
    stop() { this.stopped = true; },
    addEventListener(type, cb) { (this.listeners[type] ??= []).push(cb); },
    removeEventListener() {},
    getSettings() { return { deviceId: actualId }; },
    fire(type) { (this.listeners[type] ?? []).forEach(cb => cb()); },
  };
}

/**
 * 假的 navigator.mediaDevices。
 * @param fail      依 getUserMedia 的參數決定要不要丟錯（回傳錯誤物件或 null）
 * @param actualIds 把指定的 deviceId 對應到別的「實際 id」（模擬系統把兩支當成同一支）
 * @param gate      有給的話，getUserMedia 會等它完成才回傳（用來測「開到一半被取消」）
 * @param devices   enumerateDevices 回傳的清單
 */
export function fakeMedia({ fail = () => null, actualIds = {}, gate = null, devices = [] } = {}) {
  const media = {
    calls: [],
    tracks: [],
    async getUserMedia(constraints) {
      media.calls.push(constraints);
      if (gate) await gate;
      const err = fail(constraints);
      if (err) throw err;
      const id = constraints.audio?.deviceId?.exact;
      const track = fakeTrack(actualIds[id] ?? id ?? 'default-mic');
      media.tracks.push(track);
      return { getTracks: () => [track], getAudioTracks: () => [track] };
    },
    async enumerateDevices() { return devices; },
  };
  return media;
}

/** 假的分析節點：readDb() 回傳 channel.db（測試直接改它來模擬吹氣），close() 記錄下來 */
export function fakeChannels(initialDb = -80) {
  const channels = [];
  const createChannel = stream => {
    const channel = {
      stream,
      db: initialDb,
      closed: false,
      readDb() { return this.db; },
      close() { this.closed = true; },
    };
    channels.push(channel);
    return channel;
  };
  return { channels, createChannel };
}

/** 做一個帶 name 的錯誤（getUserMedia 的錯誤是用 name 區分） */
export function namedError(name, message = name) {
  const e = new Error(message);
  e.name = name;
  return e;
}
