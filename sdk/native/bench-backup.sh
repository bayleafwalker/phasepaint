#!/bin/sh
# Linux, after build.sh. Optional argument is a second build directory.
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
build(){
    "${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror bench-backup.c "$1/libphasepaint.a" \
      -Wl,--wrap=malloc,--wrap=calloc,--wrap=realloc,--wrap=free \
      $(sed -n 's/^Libs.private: //p' "$1/phasepaint.pc") -o "$work/$2"
}
build "${PP_BENCH_BUILD:-out}" current
if [ "$#" -gt 0 ]; then
    build "$1" baseline
    set -- "$work/baseline" "$work/current"
else
    set -- "$work/current"
fi
cd ../..
node sdk/native/bench-backup.mjs "$work" "$@"
