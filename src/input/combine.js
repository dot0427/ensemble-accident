// 合併兩個輸入來源：吹氣來自 A、音高和 active 來自 B。
//
// 例如手勢模式下：吹氣用鍵盤（空白鍵／Enter）、音高用手勢。
// 麥克風模式時 breathFrom 換成麥克風輸入（見下面的 pickInput），遊戲不用改。

export class CombinedInput {
  /**
   * @param breathFrom 提供吹氣值的輸入來源（任何有 read() 的物件）
   * @param pitchFrom  提供音高和 active 的輸入來源
   */
  constructor({ breathFrom, pitchFrom }) {
    this.breathFrom = breathFrom;
    this.pitchFrom = pitchFrom;
  }

  /** 輸入層的標準介面。每個來源只讀一次：鍵盤的 read() 會推進連發計時，讀兩次會出錯 */
  read() {
    const breathSource = this.breathFrom.read();
    const pitchSource = this.pitchFrom.read();
    return { breath: breathSource.breath, pitch: pitchSource.pitch, active: pitchSource.active };
  }
}

/**
 * 依「吹氣用什麼」「音高用什麼」挑出一位玩家的輸入來源（main.js 換輸入時呼叫）。
 * @param breathMode 'mic' | 'keyboard'
 * @param pitchMode  'gesture' | 'keyboard'
 * @param keyboard   這位玩家的鍵盤輸入
 * @param gesture    這位玩家的手勢輸入
 * @param mic        這位玩家的麥克風輸入
 *
 * 吹氣和音高都用鍵盤時直接回傳鍵盤本身：包成 CombinedInput 的話，同一個鍵盤會被讀兩次（連發計時會出錯）。
 */
export function pickInput({ breathMode, pitchMode, keyboard, gesture, mic }) {
  const breathFrom = breathMode === 'mic' ? mic : keyboard;
  const pitchFrom = pitchMode === 'gesture' ? gesture : keyboard;
  if (breathFrom === pitchFrom) return keyboard;
  return new CombinedInput({ breathFrom, pitchFrom });
}
