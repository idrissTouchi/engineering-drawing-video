#!/usr/bin/env bash
# Publish a finished video as a GitHub Release asset and print its direct URL.
#
#   scripts/publish_video.sh videos/cnc4.mp4 [tag]
#
# Needs `gh` and GH_TOKEN / GITHUB_TOKEN with contents: write.
# The release is created once; later uploads replace an asset with the same name,
# so a rebuild of a lesson updates its permanent link instead of adding a copy.
set -euo pipefail

FILE=${1:?usage: publish_video.sh <file.mp4> [tag]}
TAG=${2:-videos-v1}

[ -f "$FILE" ] || { echo "publish_video: no such file: $FILE" >&2; exit 1; }
NAME=$(basename "$FILE")
REPO=${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is not set (run inside GitHub Actions or export it)}

if ! gh release view "$TAG" >/dev/null 2>&1; then
  gh release create "$TAG" --title "Course videos" --notes "Rendered course videos, downloadable as release assets."
fi

gh release upload "$TAG" "$FILE" --clobber

URL="https://github.com/$REPO/releases/download/$TAG/$NAME"
echo "DOWNLOAD: $URL"
