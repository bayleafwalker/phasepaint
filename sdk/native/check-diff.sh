#!/bin/sh
# The library built here against the last C build (commit cac3758).
#   sh check-diff.sh [mutants_per_file] [file_name_filter]
# PP_OLD and PP_NEW name prebuilt libraries to skip either build.
set -eu
cd "$(dirname "$0")"
root=$(cd ../.. && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
old=${PP_OLD:-}
if [ -z "$old" ]; then
    mkdir "$tmp/base"
    git -C "$root" archive cac3758 sdk blood-native experiments/living/lifeblood | tar -x -C "$tmp/base"
    PP_BUILD_DIR=$tmp/old "$tmp/base/sdk/native/build.sh" >/dev/null
    old=$tmp/old/libphasepaint.so
fi
new=${PP_NEW:-}
if [ -z "$new" ]; then
    PP_BUILD_DIR=$tmp/new ./build.sh >/dev/null
    new=$tmp/new/libphasepaint.so
fi
mkdir "$tmp/corpus"
(cd "$root" && node sdk/native/check-diff-corpus.mjs "$tmp/corpus")
cc=${CC:-clang}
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
"$cc" -std=gnu11 -O2 -Wall -Wextra -Werror ${ZLIB_CFLAGS:-} -I. check-diff.c -o "$tmp/check-diff" -Wl,--export-dynamic-symbol=qsort $libs -ldl
"$tmp/check-diff" "$old" "$new" "$tmp/corpus" "${1:-60}" "${2:-}"
