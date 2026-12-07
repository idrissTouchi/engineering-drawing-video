#!/usr/bin/env bash
# Full build of Lesson 13: How to Read a Complete Mechanical Drawing.
# Narration -> timing -> SFX cues -> score/mix -> frames -> mux -> ed13.mp4
# Works on Linux/macOS and in Git Bash on Windows; run from any directory.
set -euo pipefail
cd "$(dirname "$0")"

PY=${PYTHON:-python3}
command -v "$PY" >/dev/null 2>&1 || PY=python

export VO_DIR=voed13
export LINES_FILE=ed13_lines.json
export GAP_DEFAULT=${GAP_DEFAULT:-0.5}

echo "== narration =="
"$PY" vo.py

echo "== sfx cues =="
node sfx_ed13.mjs

echo "== score + mix =="
VO_DIR="$VO_DIR" SFX_FILE="$VO_DIR/sfx.json" OUT="$VO_DIR/mix.wav" TAIL=3.0 node audio.mjs

echo "== frames =="
mkdir -p videos
OUT=videos/ed13_silent.mp4 node render_ed13.mjs

echo "== mux =="
ffmpeg -hide_banner -loglevel error -y -i videos/ed13_silent.mp4 -i "$VO_DIR/mix.wav" \
  -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart videos/ed13.mp4

ffprobe -v error -select_streams v:0 \
  -show_entries stream=width,height,r_frame_rate,codec_name \
  -show_entries format=duration,size -of default=noprint_wrappers=1 videos/ed13.mp4
echo "videos/ed13.mp4 done"
