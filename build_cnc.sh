#!/usr/bin/env bash
# Build Lesson 01 (CNC machining): script -> narration timing -> score/SFX ->
# 3D+2D frames -> mux. Everything is driven by cncvo/timing.json.
#
# Frames render in short segments that are finalized and kept, so a build that
# is interrupted (a cloud runner restart, a timeout) resumes at the next
# segment instead of starting the 10 000 frames again.
set -euo pipefail
cd "$(dirname "$0")"

FPS=30
CHUNK=${CHUNK:-900}

echo "== script -> narration input =="
node cnc_prep.mjs

# A changed script invalidates the cached takes, otherwise vo.py would reuse
# MP3s recorded from the old words.
if [ cnc_script.json -nt cncvo/timing.json ] 2>/dev/null; then
  echo "script changed: re-recording narration"
  rm -f cncvo/l*.mp3 cncvo/vo.wav cncvo/timing.json
fi

echo "== narration =="
VO_DIR=cncvo LINES_FILE=cncvo/lines.json \
  GAP_AFTER="$(cat cncvo/gaps.txt)" TAIL=2.8 python3 vo.py

echo "== cues =="
node cnc_cues.mjs

echo "== score + mix =="
TAIL=$(node -e "const t=require('./cncvo/timing.json');console.log((t.duration-t.lines[t.lines.length-1].end).toFixed(3))")
VO_DIR=cncvo SFX_FILE=cncvo/sfx.json OUT=cncvo/mix.wav TAIL="$TAIL" node audio.mjs

echo "== frames (3D machine + diagrams + FX, in $CHUNK-frame segments) =="
TOTAL=$(node -e "const t=require('./cncvo/timing.json');console.log(Math.round(t.duration*$FPS))")
PARTS=videos/cnc_parts
mkdir -p "$PARTS"
LIST="$PARTS/list.txt"
: > "$LIST"

i=0
for ((S = 0; S < TOTAL; S += CHUNK)); do
  E=$((S + CHUNK))
  [ "$E" -gt "$TOTAL" ] && E=$TOTAL
  F=$(printf '%s/seg_%03d.mp4' "$PARTS" "$i")
  if [ ! -f "$F.done" ]; then
    rm -f "$F"
    START="$S" END="$E" OUT="$F" node cnc.mjs
    touch "$F.done"
  else
    echo "segment $i already rendered"
  fi
  printf "file '%s'\n" "$(pwd)/$F" >> "$LIST"
  i=$((i + 1))
done

echo "== join silent segments =="
ffmpeg -hide_banner -loglevel error -y -f concat -safe 0 -i "$LIST" -c copy \
  -movflags +faststart videos/cnc_silent.mp4

echo "== mux =="
ffmpeg -hide_banner -loglevel error -y -i videos/cnc_silent.mp4 -i cncvo/mix.wav \
  -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart videos/cnc.mp4

ffprobe -v error -select_streams v:0 \
  -show_entries stream=width,height,r_frame_rate,codec_name \
  -show_entries format=duration,size -of default=noprint_wrappers=1 videos/cnc.mp4
echo "videos/cnc.mp4 done"

if [ -n "${PUBLISH_TAG:-}" ]; then
  bash scripts/publish_video.sh videos/cnc.mp4 "$PUBLISH_TAG"
fi
