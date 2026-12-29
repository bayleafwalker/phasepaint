#!/usr/bin/env bash
set -euo pipefail
src=$(realpath "${1:?original Cobalt print}")
mkdir -p "${2:?separate output}"
out=$(realpath "$2")
here=studio/ember/evening
[[ "$out/" != "$src/"* && "$src/" != "$out/"* ]]
bash "$here/compile.sh" "$out"
"${PY:-python3}" -B "$here/score.py" "$src" "$out"
site="$out/site"
mkdir -p "$site/media"
gzip -9nc "$out/fuel.bin" > "$site/fuel.fc.gz"
gzip -9nc "$out/owners.bin" > "$site/owners.gz"
cp "$src"/site/{?.pp,edition.pt,poster.webp,CREDIT.txt} "$site/"
cmp "$site/edition.pt" "$src/edition.pt"
cp "$out/coal.wasm" "$here"/{index.html,player.mjs,watch.mjs} sdk/tiles/edition.mjs LICENSE BLOOD-LICENSE.txt "$site/"
cp sdk/media/index.mjs "$site/media/"
echo 'The Last Coal adds a three-hour fuel, fracture and cooling score to The Cobalt Hour. The derived artwork and maps remain CC BY-SA 4.0.' >> "$site/CREDIT.txt"
mkdir -p "$site/bindings"
cp sdk/bindings/{index,editions,revisions,panel}.mjs "$site/bindings/"
