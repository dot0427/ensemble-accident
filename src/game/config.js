// 遊戲的所有可調數值都集中在這裡，之後邊玩邊調只要改這個檔案。
// 每個值的來源與理由見 docs/superpowers/specs/2026-12-10-core-gameplay-design.md
// 畫面版面（leadIn、barX、pitchTolerance、chartRestGap、character…）見 docs/superpowers/specs/2026-12-27-visual-skeleton-design.md

export const CONFIG = {
  // 預備時間（秒）：題目從畫面邊緣走到偵測條要多久，也決定捲動速度。
  // 剛好是伴奏的一小節（72 BPM × 4 拍 ≈ 3.33 秒）：4 下預備拍打完，第一個音剛好到偵測條。
  // 換歌或改 BPM 要一起改（tests/chart.test.js 有測試提醒）
  leadIn: 60 / 72 * 4,
  barX: [0.22, 0.78],     // 偵測條位置（畫面寬度的比例）：[1P, 2P]，也是樂器出口的位置；往外放，讓亮的片段從出口到中央有空間
  pitchTolerance: 0.10,   // 音高容許誤差（pitch 0–1 的單位，約 1.3 個半音；美術規格書「±10% 全行程」）
  trackLineWidth: 0.035,  // 灰色曲線畫多粗（舞台高的比例）。故意比判定範圍（2 × 0.10 × 0.6 ＝ 0.12）細：點在線上一定算對準，差一點點也算
  breathThreshold: 50,    // 吹氣門檻（breath 0–100）：大於等於這個值才算有吹氣
  maxDt: 0.1,             // 一幀最多補算幾秒：切換分頁回來時，不會一次灌進一大段
  // 鍵盤 上／下：音高停在「格子」上。點一下跳一格；按住超過 repeatDelay 秒後，每 repeatInterval 秒自動再跳一格
  keyboardStepMode: 'song',       // 格子怎麼分：'semitone' 每個半音一格；'song' 只停在這首歌用到的音（小星星 6 格，大跳音比較快）
  keyboardRepeatDelay: 0.35,      // 按住多久（秒）開始連發
  keyboardRepeatInterval: 0.05,   // 連發時每幾秒跳一格
  midiLow: 58,            // pitch 0 對應的 MIDI 音高（A#3）
  midiHigh: 71,           // pitch 1 對應的 MIDI 音高（B4）
  endPadding: 2,          // 最後一個音符結束後，再等幾秒進入結算（讓伴奏最後的和弦響完）
  chartRestGap: 0.3,      // 兩個音的空隙超過幾秒算休止（曲線斷開）；不超過就用滑音接起來（見 track.js）
  characterHeight: 0.62,  // 人物高度（舞台高的比例），兩人一樣高
  characterFootY: 0.96,   // 人物腳底的位置（舞台高的比例）
  characterGap: 0.035,    // 樂器出口離偵測條多遠（舞台寬的比例），人物往外站，身體才不會擋到偵測條附近；連接線從出口連到偵測條上的音高點
  // 人物圖：[1P, 2P]。outlet 是樂器出口在「原圖」的像素座標（翻轉前），連接線從這一點連到音高點。
  // 出口是 Claude 看圖估的，在瀏覽器裡對準樂器再微調；換圖要重新量（見 assets/characters/README.md）
  characters: [
    // faces：角落表情圖（直排四格）每一格的範圍，單位是原圖像素。x 用同一個左邊界，換格時臉才不會左右跳；
    // 寬度到那一格最右邊有圖的地方（驚嘆號、♪ 等符號寬度不同）。換圖要重新量（見 assets/characters/README.md）
    {
      src: 'assets/characters/recorder-player.png', outlet: { x: 232, y: 155 }, mirror: false, // 1P：直笛下端
      faces: {
        src: 'assets/characters/recorder-faces.png',
        cells: {
          normal: { x: 25, y: 18, w: 220, h: 176 },
          happy: { x: 25, y: 207, w: 278, h: 182 },
          surprised: { x: 25, y: 406, w: 251, h: 181 },
          note: { x: 25, y: 605, w: 263, h: 177 },
        },
      },
    },
    {
      src: 'assets/characters/sax-player.png', outlet: { x: 240, y: 245 }, mirror: true, // 2P：薩克斯風喇叭口，翻轉成面向左
      faces: {
        src: 'assets/characters/sax-faces.png',
        cells: {
          normal: { x: 43, y: 22, w: 206, h: 173 },
          happy: { x: 43, y: 218, w: 227, h: 168 },
          surprised: { x: 43, y: 406, w: 221, h: 177 },
          note: { x: 43, y: 605, w: 235, h: 176 },
        },
      },
    },
  ],

  // ---------- 手勢（MediaPipe）：設計見 docs/superpowers/specs/2026-12-18-gesture-pitch-design.md ----------
  // 座標都是「翻轉後」攝影機畫面的比例（0–1）；捏手指門檻是我的推測，要實測調整
  gestureBoundary: 0.5,       // 1P／2P 分界線（畫面寬度的比例）：手在左邊算 1P，右邊算 2P
  gestureRangeTop: 0.2,       // 作用範圍上緣（畫面高度的比例）：手在這裡 ＝ 最高音
  gestureRangeBottom: 0.8,    // 作用範圍下緣：手在這裡 ＝ 最低音；範圍越小，手移動越少就能跨完整個音域
  gesturePinchOn: 0.3,        // 捏合比例（指尖距離 ÷ 手掌大小）小於這個值 → 捏住
  gesturePinchOff: 0.45,      // 捏合比例大於這個值 → 放開（兩個門檻中間維持原狀，避免閃爍）
  gestureLostTimeout: 0.3,    // 找不到手超過幾秒才算「找不到手」（MediaPipe 偶爾漏掉一兩幀不算）
  gestureNumHands: 4,         // MediaPipe 最多偵測幾隻手（兩位玩家的左手也可能入鏡）
  gestureDetectErrorTimeout: 2, // 手部偵測連續出錯超過幾秒，就當成手勢失敗、自動改用鍵盤
  // 平滑（One Euro filter）：minCutoff 越小越不抖但越黏；beta 越大，手快速移動時越跟得上
  gestureFilter: { minCutoff: 1.0, beta: 5, dCutoff: 1.0 },

  // ---------- 判定回饋：設計見 docs/superpowers/specs/2026-12-28-feedback-design.md ----------
  // 每個音結束時給一個判定（只是視覺回饋，不影響命中率）
  gradePerfectLit: 0.8,       // PERFECT：這個音至少亮幾成
  gradePerfectError: 0.04,    // PERFECT：亮的時候平均誤差最多多少（pitch 單位；容差是 0.10，0.04 約 0.4 個半音）
  gradeGoodLit: 0.5,          // GOOD：這個音至少亮幾成
  gradeMinBlow: 0.1,          // 這個音裡至少吹幾秒才算 BAD（不到就是 MISS，例如上一個音吹過頭剛碰到）
  faceMinHold: 1,             // 角落表情換了之後至少停幾秒才可以再換（避免快速閃爍）
  faceIdleAfter: 2.5,         // 最後一個判定之後幾秒回到一般臉（句子之間不會回到一般臉）
  feedbackPop: 0.15,          // 判定字出現時從 1.3 倍縮回原大小要幾秒
  feedbackHold: 0.8,          // 判定字從出現起停幾秒（包含彈出的時間），之後開始淡出
  feedbackFade: 0.3,          // 判定字淡出要幾秒
  // 角落版面：都是「舞台高度」的比例，跟著 16:9 舞台縮放。三行字要在偵測條頂端（高度 12%）以上，才不會蓋到偵測條
  cornerMargin: 0.015,        // 離畫面邊緣多遠
  cornerFaceHeight: 0.17,     // 表情多高（在偵測條外側，可以比 12% 高）
  cornerGap: 0.012,           // 表情和字的間距
  cornerWord: { top: 0.015, size: 0.05 },   // 判定字（PERFECT 等）：上緣、字的大小
  cornerCombo: { top: 0.07, size: 0.025 },  // N COMBO
  cornerRate: { top: 0.098, size: 0.018 },  // 命中率

  // ---------- 色塊生長：設計見 docs/superpowers/specs/2026-12-29-growth-design.md ----------
  // 吹對的地方沿著題目曲線長出低多邊形色塊。數值都是起點，要在瀏覽器看了再調
  blockStep: 0.3,             // 刻度間距（秒）：每隔這麼久一個切面分界，也記一次吹氣值。1080p 全螢幕約 38 px 一格
  // 色塊的半寬（舞台高的比例）：[吹氣剛好在門檻 breathThreshold, 吹氣 100]，中間按吹氣值線性內插。
  // 最細乘上錯落 0.8 還有 0.0176，比灰線的半寬（trackLineWidth ÷ 2 ＝ 0.0175）粗，平的地方不會露出灰邊；
  // 最胖時全寬約 0.12，和判定範圍差不多
  blockWidth: [0.022, 0.06],
  blockJitter: 0.2,           // 上下頂點的粗細錯落（± 比例）：每個頂點乘 0.8 到 1.2 之間的固定係數
  blockShift: 0.35,           // 骨架點沿時間錯開多少（到較近鄰居距離的比例，小於 0.5 順序才不會亂）
  blockShade: 0.12,           // 每一格的第二個三角形暗多少（0–1），做出切面感
  // 兩位玩家的色系（取自美術規格書第 06 節），每一格從裡面挑一色，完全不透明：
  //   1P 冷色：藍綠、薄荷；2P 暖色：柔和紅、橘、暖黃、粉
  // 規格書的米白 #F1E4BD 太接近底色（色塊沒有外框，會像破了一個洞），黃 #E5CE71 和 2P 的暖黃幾乎一樣，所以沒有用
  blockColors: [['#599B9D', '#69B7A0'], ['#BD6066', '#E9A06D', '#EDCE70', '#E99CA9']],
  blockGlideParts: 6,         // 每段滑音切成幾份（中間加骨架點），色塊才會跟著 S 形曲線彎、蓋住灰線
  blockGlideWidth: 0.02,      // 滑音中間的色塊最多多粗（半寬，舞台高的比例）：比灰線的半寬（trackLineWidth ÷ 2 ＝ 0.0175）粗一點，剛好蓋住；太粗會在轉彎處岔出去
  blockMinWidth: 0.003,       // 整塊最寬不到這個值（舞台高的比例，1080p 約 3 px）就不畫：吹氣只碰到刻度一兩幀的小色點

  // ---------- 雙人融合：設計見 docs/superpowers/specs/2026-12-29-fusion-design.md ----------
  // 兩人同一刻都吹對、色塊碰到的地方，走到中央附近時融合（變胖、中間換合作色、中線上長出連接面）
  fusionZone: 1.5,            // 離中央幾秒以內的格子會融合（約 5 格，1080p 約 190 px，偵測條到中央的三分之一多）
  fusionBulge: 1.4,           // 融合時最胖變幾倍（到中央時）
  fusionCore: 0.3,            // 融合的格子分三層，分界在上下半寬的幾成處（中間的合作色層佔上下各 30%）
  fusionBridge: 0.006,        // 中線上的連接面往兩側各多寬（舞台寬的比例）
  fusionReach: 0.044,         // 兩人曲線高度差多少以內算碰得到（舞台高的比例；兩人最細的半寬相加）
  // 合作色：奶油黃（規格書色票）、柔和綠、淡粉（比 1P 的薄荷、2P 的粉淡一點才分得出來）。只用在色塊中間層，不碰到底色
  fusionColors: ['#F1E4BD', '#A9CFA0', '#F2BFCB'],

  // 結算畫面的合奏作品：整首歌兩人的色塊疊在同一條旋律上（見 src/ui/fusion.js 的 duetTriangles）
  artStep: 0.9,               // 作品的格子間距（秒）：整首歌擠進結算畫面寬度，照遊戲的 0.3 秒會變成細碎的條紋
  artWidthScale: 1,           // 作品的色塊粗細倍率

  // ---------- 聲音：設計見 docs/superpowers/specs/2026-12-27-sound-design.md（樂器音色在 src/audio/instruments.js） ----------
  soundWrongGrace: 0.2,       // 休止中連續吹超過幾秒才破音（句尾多吹一點點不會破音）
  soundGlide: 0.02,           // 音高、音量、破音量平滑跟上的時間常數（秒）：越小越跟手，太小可能有雜音
  accompanimentGain: 1.5,     // 伴奏音量（音檔本身偏小聲，邊聽邊調）
  accompanimentSrc: 'assets/audio/twinkle-accompaniment.mp3', // 伴奏檔案（相對於 index.html）
  accompanimentMaxWait: 3,    // 按開始時伴奏還沒載入完，最多等幾秒（超過就這局沒有伴奏）
  soundTestSeconds: 4,        // 麥克風設定畫面的「播放測試聲」播幾秒
  keyboardBreath: 80,         // 鍵盤按下吹氣鍵時的吹氣值：中等力度，不會觸發直笛的尖叫（門檻是 50，判定不受影響）

  // ---------- 麥克風吹氣：設計見 docs/superpowers/specs/2026-12-23-mic-breath-design.md ----------
  micLowpassHz: 250,          // 低通濾波截止頻率（Hz）：只看吹氣的低頻風聲，不看整體音量
  micCalibrateSeconds: 2,     // 量底噪要安靜幾秒
  micThresholdMargin: 15,     // 門檻 ＝ 底噪 ＋ 這麼多 dB（沒驗證過，要實測）
  micMinThreshold: -60,       // 門檻最低不低於這個 dB（麥克風幾乎完全安靜時，避免任何雜訊都算吹氣）
  micBreathScale: 2.5,        // 每高出門檻 1 dB，breath 加多少（門檻 ＝ 50，高 20 dB ＝ 100）
  micAssignHoldSeconds: 0.3,  // 分配 1P／2P 時，要連續吹超過門檻幾秒才算
  micWeakBlowMargin: 6,       // 試吹最大音量比門檻高不到這麼多 dB 時，提示「收音太小聲」
};
