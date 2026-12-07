#!/usr/bin/env bash
# One-shot environment setup for a fresh cloud machine (Codespace, VM, CI).
# Safe to re-run: every step is skipped when it is already satisfied.
set -euo pipefail
cd "$(dirname "$0")/.."

need() { command -v "$1" >/dev/null 2>&1; }

need node || { echo "Node.js 20+ is required (https://nodejs.org)"; exit 1; }
echo "node $(node -v)"

if need ffmpeg; then
  echo "ffmpeg $(ffmpeg -version | head -1 | awk '{print $3}')"
else
  echo "installing ffmpeg..."
  if need apt-get && sudo -n true 2>/dev/null; then
    sudo apt-get update && sudo apt-get install -y --no-install-recommends ffmpeg
  elif need brew; then
    brew install ffmpeg
  else
    # Cloud hosts often run without root: use a static build in ~/.local/bin.
    echo "no apt/sudo: installing a static ffmpeg into ~/.local/bin"
    mkdir -p "$HOME/.local/bin"
    tmp=$(mktemp -d)
    curl -fsSL -o "$tmp/ff.tar.xz" \
      https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz
    tar -xf "$tmp/ff.tar.xz" -C "$tmp"
    cp "$tmp"/ffmpeg-*-static/ffmpeg "$tmp"/ffmpeg-*-static/ffprobe "$HOME/.local/bin/"
    rm -rf "$tmp"
    export PATH="$HOME/.local/bin:$PATH"
    need ffmpeg || { echo "static ffmpeg install failed" >&2; exit 1; }
    echo "ffmpeg $(ffmpeg -version | head -1 | awk '{print $3}') (static, ~/.local/bin)"
  fi
fi

if need python3; then PY=python3; elif need python; then PY=python; else
  echo "Python 3.10+ is required" >&2; exit 1
fi
echo "$($PY -V)"

"$PY" -m pip install --quiet --disable-pip-version-check -r requirements.txt \
  || "$PY" -m pip install --quiet --user -r requirements.txt \
  || "$PY" -m pip install --quiet --user --break-system-packages -r requirements.txt
command -v edge-tts >/dev/null 2>&1 \
  || export PATH="$HOME/.local/bin:$PATH"

npm ci

echo
echo "ready: bash build_intro.sh   |   bash scripts/smoke.sh"
