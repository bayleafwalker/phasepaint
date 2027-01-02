#!/bin/sh
# Large paintings, with the C under address and undefined-behaviour
# sanitizers. PP_PLAYER names a built desktop player; without it the Nix
# package is built where Nix is present.
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cc=${CC:-clang}
HOME=$tmp XDG_CACHE_HOME=$tmp/cache sh -c '
  set -eu
  ../blood/assemble.sh "$1/package" native
  cd "$1/package"
  blood build life --release --emit staticlib --emit-header abi.h -o liblife.a
' sh "$tmp"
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
    -ffp-contract=off -fno-math-errno -pthread ${ZLIB_CFLAGS:-} -I"$tmp/package" -I. \
    check-large.c phasepaint.c panorama.c media.c "$tmp/package/liblife.a" -lm $libs -o "$tmp/check-large"
player=${PP_PLAYER:-}
if [ -z "$player" ] && command -v nix >/dev/null 2>&1; then
    player=$(cd ../.. && nix build .#blood --no-link --print-out-paths)/bin/phasepaint
fi
if [ -z "$player" ]; then
    echo 'check-large: no desktop player, checking the library alone' >&2
fi
python3 -B check-large.py "$tmp/check-large" ${player:+--player "$player"}
