#!/usr/bin/env bash
set -euo pipefail
out=${2:?print directory}
bash studio/trail/expose.sh "$1" "$out"
"${PY:-python3}" -B studio/trail/plate.py "$out"
"${PY:-python3}" -B studio/trail/compose.py "$out"
test -x sdk/native/out/mole || sdk/native/build.sh
sdk/tiles/build.sh
node sdk/tiles/build.mjs "$out/site"
cp studio/trail/{index.html,CREDIT.txt} "$out/site/"
node sdk/tiles/pack.mjs "$out" trail
sdk/tiles/render "$out" 0 1 | ffmpeg -y -v error -f rawvideo -video_size 3840x2160 -pix_fmt rgba -i - \
  -vf scale=1280:720 -frames:v 1 -quality 88 "$out/site/poster.webp"
bash studio/trail/movie.sh "$out"
python3 sdk/tiles/archive.py "$out"
