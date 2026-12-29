#!/usr/bin/env bash
# Stage two already compiled progressive editions with the current local SDK.
set -euo pipefail
src=$(realpath "${1:?moving-base directory}")
target=$(realpath "${2:?separate output directory}")
[[ "$src/" != "$target/"* && "$target/" != "$src/"* ]]
for name in rainlight coalglow; do
  out="$target/$name"
  node sdk/tiles/build.mjs "$out"
  cp "$src/$name"/{?.pp,edition.pt,base.pb,poster.webp,CREDIT.txt,index.html} "$out/"
  if [[ -f "$src/$name/ground.png" ]]; then cp "$src/$name/ground.png" "$out/"; fi
done
