#!/usr/bin/env bash
# From the repository root, with the native SDK and Python + numpy/scipy.
set -euo pipefail
source_file=${1:?Fastily Fireplace 1 source.webm}
out=${2:?output directory}
if [[ $(sha256sum < "$source_file" | cut -d' ' -f1) != e19ff964538e9bb0831ae396070f0ea29cee7e95d563b8dab05af92355302fe1 ]]; then
  echo 'Expected original 4K Fireplace 1 by Fastily' >&2
  exit 1
fi
mkdir -p "$out/site"
test -x sdk/native/out/mole || sdk/native/build.sh
sh sdk/tiles/build.sh
node sdk/tiles/build.mjs "$out/site"
cp studio/ember/CREDIT.txt "$out/site/"
ffmpeg -v error -y -threads 8 -i "$source_file" -frames:v 1 -pix_fmt rgb24 -f rawvideo "$out/first.rgb"
ffmpeg -v error -y -threads 8 -i "$source_file" -frames:v 720 -vf extractplanes=y -pix_fmt gray -f rawvideo "$out/heat.raw"
"${CC:-clang}" -std=c11 -O3 -Werror -Wall -Wextra studio/ember/current.c -o "$out/current"
"$out/current" search 0 0 0 0 < "$out/heat.raw" > "$out/reduced"
"$out/current" < "$out/heat.raw" > "$out/plates"
"${PY:-python3}" -B studio/ember/engrave.py "$out"
"${PY:-python3}" -B studio/ember/tiles.py "$out"
node sdk/tiles/pack.mjs "$out"
"${PY:-python3}" -B studio/ember/check.py "$out"
sdk/tiles/render "$out" 0 1 | ffmpeg -y -v error -f rawvideo -video_size 3840x2160 -pix_fmt rgba -i - \
  -vf scale=1280:720 -frames:v 1 -quality 83 "$out/site/poster.webp"
bash studio/ember/movie.sh "$out"
python3 sdk/tiles/archive.py "$out"
