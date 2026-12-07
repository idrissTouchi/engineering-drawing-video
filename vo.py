"""
English male voiceover for the GD&T short.

Neural TTS (Microsoft Edge voices, no API key) -> one MP3 per line, then a single
timed 48 kHz WAV plus vo/timing.json, which render.mjs and audio.mjs both read so
picture and sound stay locked to the narration.

Run:  python vo.py
"""
import array
import asyncio
import json
import os
import subprocess

import edge_tts

SR = 48000
VOICE = "en-US-AndrewNeural"   # warm, confident, documentary delivery
RATE = "-4%"
PITCH = "-4Hz"
LEAD = 0.50                    # silence before the first line
GAP_AFTER = [0.55, 0.50, 0.60, 0.0]
if os.environ.get("GAP_AFTER"):
    GAP_AFTER = [float(x) for x in os.environ["GAP_AFTER"].split(",")]
TAIL = float(os.environ.get("TAIL", "2.20"))   # silence after the last line
GAP_DEFAULT = float(os.environ.get("GAP_DEFAULT", "0.50"))  # gap for lines past GAP_AFTER
OUT_DIR = os.environ.get("VO_DIR", "vo")
LINES_FILE = os.environ.get("LINES_FILE", "")   # optional JSON array of lines

# One line per scene — the meaning of GD&T only.
LINES = [
    "GD&T. Geometric Dimensioning and Tolerancing: the language engineers use "
    "to say exactly what a part must be.",
    "A dimension gives you a size. GD&T gives you the space that size is allowed "
    "to live in.",
    "Every callout defines one thing: a tolerance zone. Stay inside it, and the "
    "part is good. Step outside, and it isn't.",
    "That's the meaning. Not a perfect part, but a part whose imperfection is "
    "defined. Exactly this much, and no more.",
]

if LINES_FILE:
    with open(LINES_FILE, encoding="utf-8") as fh:
        LINES = json.load(fh)


async def synth():
    os.makedirs(OUT_DIR, exist_ok=True)
    for i, line in enumerate(LINES, 1):
        path = os.path.join(OUT_DIR, f"l{i}.mp3")
        if os.path.exists(path) and os.path.getsize(path) > 2000:
            print(f"line {i}: cached")
            continue
        for attempt in range(8):
            try:
                await edge_tts.Communicate(line, VOICE, rate=RATE, pitch=PITCH).save(path)
                print(f"line {i}: {os.path.getsize(path)//1024} KB")
                break
            except Exception as exc:                      # network hiccup
                if attempt == 7:
                    raise
                print(f"line {i}: retry ({exc})")
                await asyncio.sleep(2.5)


def decode(path):
    """Decode an MP3 to mono float32 samples at SR."""
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "1",
         "-ar", str(SR), "-"],
        capture_output=True, check=True,
    ).stdout
    pcm = array.array("f")
    pcm.frombytes(raw)
    return pcm


def trim(pcm, thresh=0.008):
    """Drop TTS padding silence at both ends."""
    head = 0
    while head < len(pcm) and abs(pcm[head]) < thresh:
        head += 1
    tail = len(pcm) - 1
    while tail > head and abs(pcm[tail]) < thresh:
        tail -= 1
    head = max(0, head - int(0.012 * SR))
    tail = min(len(pcm) - 1, tail + int(0.03 * SR))
    return pcm[head:tail + 1]


def fade(pcm, ms=10):
    n = int(SR * ms / 1000)
    for i in range(min(n, len(pcm))):
        pcm[i] *= i / n
        pcm[-1 - i] *= i / n
    return pcm


async def main():
    await synth()

    clips = [fade(trim(decode(os.path.join(OUT_DIR, f"l{i}.mp3")))) for i in range(1, len(LINES) + 1)]

    starts, cursor = [], LEAD
    for i, clip in enumerate(clips):
        starts.append(cursor)
        cursor += len(clip) / SR + (GAP_AFTER[i] if i < len(GAP_AFTER) else GAP_DEFAULT)

    total = cursor + TAIL
    n = int(total * SR)
    master = array.array("f", bytes(4 * n))

    for clip, start in zip(clips, starts):
        off = int(start * SR)
        for k, v in enumerate(clip):
            master[off + k] += v

    # levelling: speech RMS to about -18 dBFS, peaks under control
    voiced = [abs(v) for v in master if abs(v) > 0.005]
    rms = (sum(v * v for v in voiced) / max(1, len(voiced))) ** 0.5
    gain = min(6.0, 0.126 / max(rms, 1e-6))
    peak = max((abs(v) for v in master), default=0.0) * gain
    if peak > 0.92:
        gain *= 0.92 / peak
    for i in range(n):
        master[i] = max(-0.98, min(0.98, master[i] * gain))

    # 16-bit stereo WAV
    data = bytearray()
    for v in master:
        s = int(v * 32767)
        data += int(s).to_bytes(2, "little", signed=True) * 2
    hdr = bytearray()
    hdr += b"RIFF" + (36 + len(data)).to_bytes(4, "little") + b"WAVEfmt "
    hdr += (16).to_bytes(4, "little") + (1).to_bytes(2, "little")
    hdr += (2).to_bytes(2, "little") + SR.to_bytes(4, "little")
    hdr += (SR * 4).to_bytes(4, "little") + (4).to_bytes(2, "little")
    hdr += (16).to_bytes(2, "little") + b"data" + len(data).to_bytes(4, "little")
    with open(os.path.join(OUT_DIR, "vo.wav"), "wb") as fh:
        fh.write(bytes(hdr) + bytes(data))

    lines = [
        {"i": i + 1, "text": LINES[i], "start": round(starts[i], 3),
         "dur": round(len(clips[i]) / SR, 3),
         "end": round(starts[i] + len(clips[i]) / SR, 3)}
        for i in range(len(LINES))
    ]
    with open(os.path.join(OUT_DIR, "timing.json"), "w", encoding="utf-8") as fh:
        json.dump({"voice": VOICE, "duration": round(total, 3), "lines": lines}, fh, indent=2)

    print(f"vo.wav {total:.2f}s  gain {gain:.2f}  lines {len(lines)}")
    for ln in lines:
        print(f"  {ln['i']}: {ln['start']:6.2f} -> {ln['end']:6.2f}  ({ln['dur']:.2f}s)")


asyncio.run(main())
