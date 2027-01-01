#!/bin/sh
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
node check-water.mjs "$work"
"${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror bench-gallery.c -Lout -lphasepaint \
    -Wl,-rpath,"$PWD/out" -o "$work/bench"
cd "$work"
echo 'RGBA file mode size median_ms p95_ms resident_B peak_B RSS_KiB'
for size in small wide; do
    expected=
    for mode in draw stage replace; do
        for file in whole.pp water.pp whole.pn; do
            result=$(./bench "$file" "$mode" "$size")
            echo "$result"
            hash=${result%% *}
            if [ -z "$expected" ]; then expected=$hash; fi
            test "$hash" = "$expected"
        done
    done
done
