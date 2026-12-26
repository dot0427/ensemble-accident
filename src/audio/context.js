// 整個遊戲共用一個 AudioContext（瀏覽器的音訊引擎）。
//
// 為什麼要共用：
// - 遊戲的時鐘是 AudioContext.currentTime（game.js），之後的伴奏也要用同一個時鐘才會同步
// - 麥克風的分析節點（mic.js）也要建在 AudioContext 上
// - 瀏覽器要使用者點擊後 AudioContext 才會開始跑（resume），共用的話點一次就全部啟動

let audioContext = null;

/** 第一次呼叫時建立，之後都回傳同一個 */
export function getAudioContext() {
  if (!audioContext) audioContext = new AudioContext();
  return audioContext;
}
