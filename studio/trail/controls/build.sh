#!/bin/bash
set -eu
out=$2/site
mkdir -p "$out/media"
cp "$1/site/"{*.pp,edition.pt,ground.png,poster.webp,CREDIT.txt,BLOOD-LICENSE.txt,LICENSE} "$out"
cp sdk/{core,host}.mjs sdk/tiles/{edition,present,scatter,resident}.mjs experiments/living/lifeblood/{life.wasm,program.mjs} "$out"
cp sdk/media/index.mjs "$out/media"
cp studio/trail/controls/{index.html,direct.mjs} "$out"
"${PY:-python3}" -B studio/trail/controls/compile.py "$1" "$out"
mkdir -p "$out/bindings"
cp sdk/bindings/{index,editions,revisions,panel}.mjs "$out/bindings/"
