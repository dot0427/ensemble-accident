# 產生小星星伴奏的 MIDI 檔（樂譜檔），拖進 GarageBand 就會變成鋼琴，再匯出成 MP3 當遊戲伴奏。
#
# 執行：在專案根目錄打  python3 tools/accompaniment/make_midi.py
# 產生：tools/accompaniment/twinkle-accompaniment-72bpm.mid
#
# 只用 Python 內建功能，不用安裝套件。
#
# 伴奏的規則（理由見對話紀錄／聲音的設計文件）：
#   - 72 BPM、4/4 拍、C 大調，和遊戲的譜面（src/game/chart.js）一樣
#   - 第 1 小節是 4 下預備拍（高音 Do），歌從第 2 小節開始；
#     遊戲的預備時間 leadIn 要剛好是一小節（60 / 72 × 4 ≈ 3.33 秒），預備拍打完第一個音剛好到偵測條
#   - 只彈和弦、不彈旋律：旋律是玩家要吹的
#   - 所有音都在 C4（262 Hz）以上：麥克風判斷吹氣只看 250 Hz 以下的低頻，伴奏避開那裡，
#     喇叭的聲音才比較不會被當成吹氣（所以也沒有貝斯和大鼓）

import struct
from pathlib import Path

BPM = 72
TICKS = 480          # 一拍分成幾個 tick（MIDI 的時間單位）
OUT = Path(__file__).with_name('twinkle-accompaniment-72bpm.mid')

# 和弦的組成音（MIDI 音高：60 = 中央 Do = C4）
CHORDS = {
    'C': [60, 64, 67],   # Do Mi Sol
    'F': [60, 65, 69],   # Do Fa La
    'G': [62, 67, 71],   # Re Sol Si（不用低音 Si 3，因為它低於 250 Hz）
}

# 每小節兩個和弦、各 2 拍；12 小節對應小星星的 6 句（每句 2 小節）
SONG = [
    ('C', 'C'), ('F', 'C'),   # 一閃一閃亮晶晶
    ('F', 'C'), ('G', 'C'),   # 滿天都是小星星
    ('C', 'F'), ('C', 'G'),   # 掛在天上放光明
    ('C', 'F'), ('C', 'G'),   # 好像許多小眼睛
    ('C', 'C'), ('F', 'C'),   # 一閃一閃亮晶晶
    ('F', 'C'), ('G', 'C'),   # 滿天都是小星星
]


def var_len(n):
    """MIDI 的「可變長度」數字格式：每個位元組放 7 個位元，最後一個位元組以外的最高位元設成 1"""
    out = [n & 0x7F]
    n >>= 7
    while n:
        out.insert(0, (n & 0x7F) | 0x80)
        n >>= 7
    return bytes(out)


def build_events():
    """回傳 [(絕對 tick, 事件位元組), ...]"""
    events = []

    def note(beat, length_beats, pitch, velocity):
        start = round(beat * TICKS)
        end = round((beat + length_beats) * TICKS)
        events.append((start, bytes([0x90, pitch, velocity])))   # 按下
        events.append((end, bytes([0x80, pitch, 0])))            # 放開

    # 第 1 小節：4 下預備拍，高音 Do（C6），短短的
    for b in range(4):
        note(b, 0.25, 84, 72 if b == 0 else 60)

    # 第 2–13 小節：每拍彈一次和弦，每小節第 1 拍稍微重一點
    beat = 4
    for first, second in SONG:
        for half, chord_name in enumerate((first, second)):
            for i in range(2):
                accent = (half == 0 and i == 0)   # 每小節的第 1 拍
                for p in CHORDS[chord_name]:
                    note(beat, 0.9, p, 62 if accent else 50)
                beat += 1

    # 結尾：C 和弦（多加高音 Do）延長 2 拍
    for p in CHORDS['C'] + [72]:
        note(beat, 2, p, 58)

    return events


def build_midi():
    tempo = round(60_000_000 / BPM)   # 一拍幾微秒
    head = (
        b'\x00\xFF\x51\x03' + tempo.to_bytes(3, 'big')   # 速度
        + b'\x00\xFF\x58\x04\x04\x02\x18\x08'            # 4/4 拍
        + b'\x00\xFF\x59\x02\x00\x00'                    # C 大調
        + b'\x00\xC0\x00'                                # 音色：鋼琴
    )
    body = b''
    last = 0
    # 同一個 tick 先放開再按下，連續兩拍同一個音才不會被吃掉
    for tick, data in sorted(build_events(), key=lambda e: (e[0], e[1][0] != 0x80)):
        body += var_len(tick - last) + data
        last = tick
    track = head + body + b'\x00\xFF\x2F\x00'            # 曲目結束
    return (
        b'MThd' + struct.pack('>IHHH', 6, 0, 1, TICKS)   # 格式 0、一個音軌
        + b'MTrk' + struct.pack('>I', len(track)) + track
    )


if __name__ == '__main__':
    OUT.write_bytes(build_midi())
    print(f'已產生 {OUT}')
