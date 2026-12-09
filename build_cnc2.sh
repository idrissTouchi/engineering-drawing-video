#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
FPS=30
CHUNK=${CHUNK:-900}
DIR=cnc2vo
SCRIPT=cnc2_script.json VO_DIR=$DIR node cnc_prep.mjs
if [ cnc2_script.json -nt $DIR/timing.json ] 2>/dev/null; then
  rm -f $DIR/l*.mp3 $DIR/vo.wav $DIR/timing.json
fi
VO_DIR=$DIR LINES_FILE=$DIR/lines.json GAP_AFTER="$(cat $DIR/gaps.txt)" TAIL=2.8 python3 vo.py
SCRIPT=cnc2_script.json VO_DIR=$DIR node cnc_cues.mjs
TAIL=$(node -e "const t=require('./$DIR/timing.json');console.log((t.duration-t.lines[t.lines.length-1].end).toFixed(3))")
VO_DIR=$DIR SFX_FILE=$DIR/sfx.json OUT=$DIR/mix.wav TAIL="$TAIL" node audio.mjs
TOTAL=$(node -e "const t=require('./$DIR/timing.json');console.log(Math.round(t.duration*$FPS))")
PARTS=videos/cnc2_parts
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
    START="$S" END="$E" OUT="$F" PRESET="${PRESET:-ultrafast}" CRF="${CRF:-21}" node cnc2.mjs
    touch "$F.done"
  else
    echo "segment $i already rendered"
  fi
  printf "file '%s'\n" "$(pwd)/$F" >> "$LIST"
  i=$((i + 1))
done
ffmpeg -hide_banner -loglevel error -y -f concat -safe 0 -i "$LIST" -c copy -movflags +faststart videos/cnc2_silent.mp4
ffmpeg -hide_banner -loglevel error -y -i videos/cnc2_silent.mp4 -i $DIR/mix.wav -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart videos/cnc2.mp4
