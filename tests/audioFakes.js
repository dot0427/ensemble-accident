// 測試用的假 AudioContext：不發出聲音，只記錄建立了哪些節點、設定了哪些值。
// 檔名沒有 .test，所以 node --test 不會把它當成測試檔。
//
// 每個 AudioParam（例如 gain.gain、osc.frequency）是 { value, calls }：
//   calls 記錄 [方法名, 值, 時間]，例如 ['setTargetAtTime', 0, 1]

class FakeParam {
  constructor(value = 0) {
    this.value = value;
    this.calls = [];
  }
  setTargetAtTime(v, t) { this.calls.push(['setTargetAtTime', v, t]); }
  setValueAtTime(v, t) { this.value = v; this.calls.push(['setValueAtTime', v, t]); }
  linearRampToValueAtTime(v, t) { this.calls.push(['linearRampToValueAtTime', v, t]); }
  cancelScheduledValues(t) { this.calls.push(['cancelScheduledValues', null, t]); }
}

class FakeNode {
  constructor(type, params = {}) {
    this.type = type;
    this.connections = [];  // connect 到哪些節點
    this.started = [];      // start 的參數
    this.stopped = [];      // stop 的參數
    for (const [name, value] of Object.entries(params)) this[name] = new FakeParam(value);
  }
  connect(node) { this.connections.push(node); return node; }
  disconnect() { this.connections = []; }
  start(...args) { this.started.push(args); }
  stop(...args) { this.stopped.push(args); }
}

export class FakeAudioContext {
  constructor() {
    this.currentTime = 0;
    this.state = 'running';
    this.sampleRate = 48000;
    this.destination = new FakeNode('destination');
    this.created = [];  // 依建立順序記錄所有節點
  }
  resume() { this.state = 'running'; return Promise.resolve(); }
  make(node) { this.created.push(node); return node; }
  createOscillator() { return this.make(new FakeNode('oscillator', { frequency: 440, detune: 0 })); }
  createGain() { return this.make(new FakeNode('gain', { gain: 1 })); }
  createBiquadFilter() { return this.make(new FakeNode('biquad', { frequency: 350, Q: 1, gain: 0 })); }
  createWaveShaper() { return this.make(new FakeNode('waveshaper')); }
  createBufferSource() { return this.make(new FakeNode('buffersource')); }
  createDynamicsCompressor() {
    return this.make(new FakeNode('compressor', { threshold: -24, ratio: 12, knee: 30, attack: 0.003, release: 0.25 }));
  }
  createBuffer(channels, length, sampleRate) {
    const data = new Float32Array(length);
    return { length, sampleRate, numberOfChannels: channels, getChannelData: () => data };
  }
  decodeAudioData() { return Promise.resolve({ duration: 47.5, fake: true }); }
  /** 找出某一種節點（例如 'buffersource'） */
  nodesOf(type) { return this.created.filter(n => n.type === type); }
}

/** AudioParam 的最後一筆設定 */
export const last = param => param.calls[param.calls.length - 1];
