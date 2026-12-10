#!/usr/bin/env bash
# Render a few PNG frames instead of the whole video, for layout checks.
#   bash scripts/smoke.sh            # intro, default times
#   bash scripts/smoke.sh ed13 4,20,40
# Frames land in smoke_frames/.
set -euo pipefail
cd "$(dirname "$0")/.."

VIDEO=${1:-intro}
TIMES=${2:-4,20,40}

case "$VIDEO" in
  intro) DIR=introvo; LINES=intro_lines.json; RENDER=render_intro.mjs ;;
  ed13)  DIR=voed13;  LINES=ed13_lines.json;  RENDER=render_ed13.mjs ;;
  showcase) DIR=showcasevo; LINES=; RENDER=showcase.mjs ;;
  cnc) DIR=cncvo; LINES=cncvo/lines.json; RENDER=cnc.mjs ;;
  cnc2) DIR=cnc2vo; LINES=cnc2vo/lines.json; RENDER=cnc2.mjs ;;
  cnc3) DIR=cnc3vo; LINES=cnc3vo/lines.json; RENDER=cnc3.mjs ;;
  cnc4) DIR=cnc4vo; LINES=cnc4vo/lines.json; RENDER=cnc4.mjs ;;
  *) echo "unknown video: $VIDEO (expected intro, ed13, showcase, cnc, cnc2, cnc3 or cnc4)" >&2; exit 2 ;;
esac

PY=${PYTHON:-python3}
command -v "$PY" >/dev/null 2>&1 || PY=python

# The frame timeline comes from the narration, so it has to exist first.
if [ "$VIDEO" = showcase ]; then
  [ -f "$DIR/timing.json" ] || node showcase_timeline.mjs
elif [ "$VIDEO" = cnc ]; then
  if [ ! -f "$DIR/timing.json" ]; then
    node cnc_prep.mjs
    VO_DIR=$DIR LINES_FILE=$LINES GAP_AFTER="$(cat cncvo/gaps.txt)" TAIL=2.8 "$PY" vo.py
  fi
elif [ "$VIDEO" = cnc2 ]; then
  if [ ! -f "$DIR/timing.json" ]; then
    SCRIPT=cnc2_script.json VO_DIR=$DIR node cnc_prep.mjs
    VO_DIR=$DIR LINES_FILE=$LINES GAP_AFTER="$(cat $DIR/gaps.txt)" TAIL=2.8 "$PY" vo.py
  fi
elif [ "$VIDEO" = cnc3 ]; then
  if [ ! -f "$DIR/timing.json" ]; then
    SCRIPT=cnc3_script.json VO_DIR=$DIR node cnc_prep.mjs
    VO_DIR=$DIR LINES_FILE=$LINES GAP_AFTER="$(cat $DIR/gaps.txt)" TAIL=2.8 "$PY" vo.py
  fi
elif [ "$VIDEO" = cnc4 ]; then
  if [ ! -f "$DIR/timing.json" ]; then
    SCRIPT=cnc4_script.json VO_DIR=$DIR node cnc_prep.mjs
    VO_DIR=$DIR LINES_FILE=$LINES GAP_AFTER="$(cat $DIR/gaps.txt)" TAIL=2.8 "$PY" vo.py
  fi
elif [ ! -f "$DIR/timing.json" ]; then
  VO_DIR=$DIR LINES_FILE=$LINES GAP_DEFAULT=0.5 "$PY" vo.py
fi

rm -rf smoke_frames
MODE=dump TIMING="$DIR/timing.json" TIMES="$TIMES" DUMP=smoke_frames node "$RENDER"
ls -1 smoke_frames
