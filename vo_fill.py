"""Fill any missing / tiny MP3s for a lesson, with patience and spacing.
Run: VO_DIR=voed07 LINES_FILE=ed07_lines.json py vo_fill.py
"""
import asyncio, json, os, sys
import edge_tts

VOICE = "en-US-AndrewNeural"
RATE, PITCH = "-4%", "-4Hz"
OUT_DIR = os.environ.get("VO_DIR", "voed07")
LINES_FILE = os.environ.get("LINES_FILE", "ed07_lines.json")

with open(LINES_FILE, encoding="utf-8") as fh:
    LINES = json.load(fh)


def good(p):
    return os.path.exists(p) and os.path.getsize(p) > 2000


async def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    missing = [i for i in range(1, len(LINES) + 1)
               if not good(os.path.join(OUT_DIR, f"l{i}.mp3"))]
    print("missing", len(missing), "of", len(LINES), flush=True)
    for i in missing:
        p = os.path.join(OUT_DIR, f"l{i}.mp3")
        for attempt in range(1, 21):
            try:
                await edge_tts.Communicate(LINES[i - 1], VOICE, rate=RATE, pitch=PITCH).save(p)
                if good(p):
                    print(f"line {i}: ok ({os.path.getsize(p)//1024} KB) attempt {attempt}", flush=True)
                    break
                raise RuntimeError("empty")
            except Exception as exc:
                print(f"line {i}: try {attempt} ({type(exc).__name__})", flush=True)
                if os.path.exists(p):
                    os.remove(p)
                await asyncio.sleep(min(20, 1.5 * attempt))
        else:
            print(f"line {i}: FAILED", flush=True)
            sys.exit(1)
        await asyncio.sleep(0.8)
    print("all lines present", flush=True)


asyncio.run(main())
