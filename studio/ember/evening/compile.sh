#!/usr/bin/env bash
set -eu
out=$(realpath "$1")
for target in native wasm; do
  work="$out/$target"
  sh sdk/blood/assemble.sh "$work" "$target"
  cat studio/ember/evening/{light,hearth}.blood >> "$work/src/life.blood"
  sed -i 's/symbols: \[/symbols: ["hearth_support","hearth_light","hearth_request","hearth_band","hearth_plate","hearth_flame",/' "$work/package.blood"
  if [[ $target == wasm ]]; then
    (cd "$work"; blood build life --target wasm32 --release --emit cdylib --opt z -o ../coal.wasm)
  else
    (cd "$work"; blood build life --release --emit staticlib --emit-header abi.h -o liblife.a)
  fi
done
"${CC:-clang}" -O3 -Wall -Wextra -Werror -I"$out/native" studio/ember/evening/coal.c "$out/native/liblife.a" -pthread -o "$out/coal"
