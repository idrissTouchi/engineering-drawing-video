#!/usr/bin/env bash
# Full build of the Engineering Drawing course intro (7 scenes, ~69 s).
# Narration -> timing -> SFX cues -> score/mix -> frames -> mux -> intro.mp4
# Works on Linux/macOS and in Git Bash on Windows; run from any directory.
set -euo pipefail
cd "$(dirname "$0")"

PY=${PYTHON:-python3}
command -v "$PY" >/dev/null 2>&1 || PY=python

export VO_DIR=introvo
export LINES_FILE=intro_lines.json
export GAP_DEFAULT=${GAP_DEFAULT:-0.5}

echo "== narration =="
"$PY" vo.py

echo "== sfx cues =="
node sfx_intro.mjs

echo "== score + mix =="
VO_DIR="$VO_DIR" SFX_FILE="$VO_DIR/sfx.json" OUT="$VO_DIR/mix.wav" TAIL=2.2 node audio.mjs

echo "== frames =="
node render_intro.mjs
mkdir -p videos && mv -f intro_silent.mp4 videos/intro_silent.mp4

echo "== mux =="
ffmpeg -hide_banner -loglevel error -y -i videos/intro_silent.mp4 -i "$VO_DIR/mix.wav" \
  -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart videos/intro.mp4

ffprobe -v error -select_streams v:0 \
  -show_entries stream=width,height,r_frame_rate,codec_name \
  -show_entries format=duration,size -of default=noprint_wrappers=1 videos/intro.mp4
echo "videos/intro.mp4 done"
