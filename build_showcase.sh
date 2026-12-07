#!/usr/bin/env bash
# Build the ANIMATION LAB reel: beat sheet -> score/SFX -> 3D+2D frames -> mux.
# No narration: the reel is driven by showcase_beats.json, so it renders in the
# cloud with nothing but Node, ffmpeg and the npm packages.
set -euo pipefail
cd "$(dirname "$0")"

echo "== beat sheet =="
node showcase_timeline.mjs

echo "== score + mix =="
VO_DIR=showcasevo SFX_FILE=showcasevo/sfx.json OUT=showcasevo/mix.wav TAIL=0 node audio.mjs

echo "== frames (2D + 3D + FX) =="
mkdir -p videos
OUT=videos/showcase_silent.mp4 node showcase.mjs

echo "== mux =="
ffmpeg -hide_banner -loglevel error -y -i videos/showcase_silent.mp4 -i showcasevo/mix.wav \
  -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart videos/showcase.mp4

ffprobe -v error -select_streams v:0 \
  -show_entries stream=width,height,r_frame_rate,codec_name \
  -show_entries format=duration,size -of default=noprint_wrappers=1 videos/showcase.mp4
echo "videos/showcase.mp4 done"
