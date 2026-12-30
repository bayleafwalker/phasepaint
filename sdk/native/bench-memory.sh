#!/bin/sh
# Linux. Build sdk/native first. Each row runs in its own process.
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
"${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror bench-memory.c out/libphasepaint.a -lm -pthread -o "$work/bench"
for file in ../../blood-native/packs/demo.qfp.gz ../../experiments/longform/demo.qfp.gz; do
    echo "$file"
    gzip -dc "$file" > "$work/scene"
    for count in 1 16; do
        "$work/bench" "$work/scene" normal "$count"
        "$work/bench" "$work/scene" compact "$count"
    done
    "$work/bench" "$work/scene" switch 1
    "$work/bench" "$work/scene" separate 1
done
