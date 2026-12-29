#!/bin/sh
set -eu
cd "$(dirname "$0")"
test -f ../native/out/libphasepaint.a || ../native/build.sh
"${CC:-clang}" -std=c11 -O3 -Wall -Wextra -Werror render.c ../native/out/libphasepaint.a -pthread -o render
