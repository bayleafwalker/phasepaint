#!/usr/bin/env bash
# Optional argument is a previous static library with the same gallery ABI.
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
node check-water.mjs "$work"
read -ra libs <<< "$(sed -n 's/^Libs.private: //p' out/phasepaint.pc)"
build() {
    "${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror bench-pan-open.c "$1" "${libs[@]}" -o "$work/$2"
}
build "${PP_BENCH_LIB:-out/libphasepaint.a}" current
variants=(current)
if [[ $# == 1 ]]; then
    build "$1" previous
    variants=(previous current)
fi
cd "$work"
echo 'version RGBA file median_ms p95_ms cpu_median_ms resident_B peak_B transient_B'
expected=
for file in whole.pn whole.pp water.pp water.gz limit.gz sparse.pn dense.pn scattered.pn bands.pn; do
    if [[ $file == sparse.pn ]]; then expected=; fi
    for version in "${variants[@]}"; do
        result=$(./"$version" "$file")
        echo "$version $result"
        hash=${result%% *}
        if [[ -z $expected ]]; then expected=$hash; fi
        test "$hash" = "$expected"
    done
done
