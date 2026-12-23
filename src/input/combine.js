// 合併兩個輸入來源：吹氣來自 A、音高和 active 來自 B。
//
// 例如手勢模式下：吹氣用鍵盤（空白鍵／Enter）、音高用手勢。
// 之後接麥克風時，只要把 breathFrom 換成麥克風輸入，遊戲不用改。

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
