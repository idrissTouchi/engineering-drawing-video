#!/usr/bin/env bash
# Build Lesson 04 (Cutting tools and tool selection): script -> narration
# timing -> score/SFX -> 3D+2D frames -> mux. Same pipeline and look as 01/02/03.
#
# Frames render in short segments that are finalized and kept, so a build that
# is interrupted (a cloud runner restart, a timeout) resumes at the next
# segment instead of starting all the frames again.
set -euo pipefail
cd "$(dirname "$0")"

FPS=30
CHUNK=${CHUNK:-900}
DIR=cnc4vo

echo "== script -> narration input =="
SCRIPT=cnc4_script.json VO_DIR=$DIR node cnc_prep.mjs

# A changed script invalidates the cached takes, otherwise vo.py would reuse
# MP3s recorded from the old words.
if [ cnc4_script.json -nt $DIR/timing.json ] 2>/dev/null; then
  echo "script changed: re-recording narration"
  rm -f $DIR/l*.mp3 $DIR/vo.wav $DIR/timing.json
fi

echo "== narration =="
VO_DIR=$DIR LINES_FILE=$DIR/lines.json \
  GAP_AFTER="$(cat $DIR/gaps.txt)" TAIL=2.8 python3 vo.py

echo "== cues =="
SCRIPT=cnc4_script.json VO_DIR=$DIR node cnc_cues.mjs

echo "== score + mix =="
TAIL=$(node -e "const t=require('./$DIR/timing.json');console.log((t.duration-t.lines[t.lines.length-1].end).toFixed(3))")
VO_DIR=$DIR SFX_FILE=$DIR/sfx.json OUT=$DIR/mix.wav TAIL="$TAIL" node audio.mjs

echo "== frames (in $CHUNK-frame segments) =="
TOTAL=$(node -e "const t=require('./$DIR/timing.json');console.log(Math.round(t.duration*$FPS))")
PARTS=videos/cnc4_parts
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
    START="$S" END="$E" OUT="$F" PRESET="${PRESET:-ultrafast}" CRF="${CRF:-21}" node cnc4.mjs
    touch "$F.done"
  else
    echo "segment $i already rendered"
  fi
  printf "file '%s'\n" "$(pwd)/$F" >> "$LIST"
  i=$((i + 1))
done

echo "== join silent segments =="
ffmpeg -hide_banner -loglevel error -y -f concat -safe 0 -i "$LIST" -c copy \
  -movflags +faststart videos/cnc4_silent.mp4

echo "== mux =="
ffmpeg -hide_banner -loglevel error -y -i videos/cnc4_silent.mp4 -i $DIR/mix.wav \
  -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart videos/cnc4.mp4

ffprobe -v error -select_streams v:0 \
  -show_entries stream=width,height,r_frame_rate,codec_name \
  -show_entries format=duration,size -of default=noprint_wrappers=1 videos/cnc4.mp4
echo "videos/cnc4.mp4 done"

# A permanent direct link, not a chat file. Set PUBLISH_TAG=videos-v1 in CI or
# in a shell that has GH_TOKEN; a local build without it simply skips this.
if [ -n "${PUBLISH_TAG:-}" ]; then
  bash scripts/publish_video.sh videos/cnc4.mp4 "$PUBLISH_TAG"
fi
