#!/bin/sh
# Large paintings, with the library under address and undefined-behaviour
# sanitizers. PP_PLAYER names a built desktop player; without it the Nix
# package is built where Nix is present.
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cc=${CC:-clang}
PP_SANITIZE=1 PP_BUILD_DIR=$tmp/lib ./build.sh
libs=${ZLIB_LIBS:--lz}
if [ -z "${ZLIB_CFLAGS:-}" ] && ! echo '#include <zlib.h>' | "$cc" -E -x c - >/dev/null 2>&1; then
    for pc in /nix/store/*-zlib-*-dev/share/pkgconfig/zlib.pc; do
        [ -f "$pc" ] || continue
        inc=$(sed -n 's/^includedir=//p' "$pc")
        lib=$(sed -n 's/^sharedlibdir=//p' "$pc")
        [ -f "$inc/zlib.h" ] && [ -f "$lib/libz.so" ] || continue
        ZLIB_CFLAGS="-I$inc"
        libs="-L$lib -Wl,-rpath,$lib -lz"
        break
    done
fi
"$cc" -std=c11 -O1 -g -Wall -Wextra -Werror -fsanitize=address,undefined -fno-sanitize-recover=all \
    -pthread ${ZLIB_CFLAGS:-} -I. \
    check-large.c "$tmp/lib/libphasepaint.a" -lm $libs -o "$tmp/check-large"
player=${PP_PLAYER:-}
if [ -z "$player" ] && command -v nix >/dev/null 2>&1; then
    player=$(cd ../.. && nix build .#blood --no-link --print-out-paths)/bin/phasepaint
fi
if [ -z "$player" ]; then
    echo 'check-large: no desktop player, checking the library alone' >&2
fi
python3 -B check-large.py "$tmp/check-large" ${player:+--player "$player"}
