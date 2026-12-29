#!/usr/bin/env bash
set -euo pipefail
f=${1:?input}
D=${2:?print}
expected=b9093c23b8c70201e493c89a359b62e149acac7cf11300e502b58854594776cd
[[ $(sha256sum < "$f" | cut -d" " -f1) == "$expected" ]] || { echo "Expected Allen Yan's original Pixabay 225951.mp4" >&2; exit 1; }
echo 'b9093c23b8c70201e493c89a359b62e149acac7cf11300e502b58854594776cd  -' | (read -r expected dash; test "$(sha256sum < "$f" | cut -d' ' -f1)" = "$expected") || { echo "Expected Allen Yan's original Pixabay 225951.mp4" >&2; exit 1; }
for t in 0 1 2 3 4 5 6 7 12 23 36 49 62 76; do
  ffmpeg -threads 4 -loglevel error -ss "$t" -i "$f" -map 0:v:0 -frames:v 1 -pix_fmt rgb24 -f rawvideo -y "$D/$t.rgb"
done
