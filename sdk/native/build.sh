#!/bin/sh
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
work=$tmp/package
trap 'rm -rf "$tmp"' EXIT
export HOME=$tmp XDG_CACHE_HOME=$tmp/cache
out=${PP_BUILD_DIR:-out}
mkdir -p "$out"
../blood/assemble.sh "$work" native
(cd "$work"; blood build life --release --emit staticlib --emit-header abi.h -o liblife.a)
cc=${CC:-clang}
"$cc" -std=c11 -O2 -Wall -Wextra -Werror -fPIC -I"$work" -c phasepaint.c -o "$work/api.o"
"$cc" -std=c11 -O2 -Wall -Wextra -Werror -fPIC -ffp-contract=off -fno-math-errno -I"$work" -c panorama.c -o "$work/pn.o"
# Hide every generated Blood helper, including generic names like "phase",
# in both the static archive and the shared object.
"$cc" -nostdlib -r -o "$work/combined.o" "$work/api.o" "$work/pn.o" "$work/liblife.a"
objcopy --wildcard --keep-global-symbol='pp_*' "$work/combined.o" "$work/phasepaint.o"
set -- "$work/phasepaint.o"
libs=
flags=-DPP_DECODED_ONLY
if [ "${PP_DECODED_ONLY:-0}" != 1 ]; then
    flags=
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
    "$cc" -std=c11 -O2 -Wall -Wextra -Werror -fPIC ${ZLIB_CFLAGS:-} -c media.c -o "$work/media.o"
    set -- "$@" "$work/media.o"
fi
ar rcs "$work/libphasepaint.a" "$@"
cp "$work/libphasepaint.a" "$out/"
echo 'PHASEPAINT_1 { global: pp_*; local: *; };' > "$work/exports.map"
soname=
if [ "${PP_VERSIONED:-0}" = 1 ]; then
    soname=-Wl,-soname,libphasepaint.so.1
fi
"$cc" -shared -pthread -Wl,-z,defs -Wl,--version-script="$work/exports.map" $soname \
    -o "$out/libphasepaint.so" "$@" -lm $libs
if [ -n "$soname" ]; then
    ln -sf libphasepaint.so "$out/libphasepaint.so.1"
fi
cp phasepaint.h panorama.h media.h request.h "$out/"
cat > "$out/phasepaint.pc" <<'PC'
prefix=${pcfiledir}
Name: Phasepaint
Description: Headless Lifeblood program decoder
Libs: -L${prefix} -lphasepaint
Libs.private: -pthread -lm
Cflags: -I${prefix}
PC
printf 'Version: %s\n' "$(cat VERSION)" >> "$out/phasepaint.pc"
if [ -n "$libs" ]; then
    sed -i "s|^Libs.private:.*|& $libs|" "$out/phasepaint.pc"
fi
"$cc" $flags -std=c11 -Wall -Wextra -Werror mole.c -L"$out" -lphasepaint -Wl,-rpath,'$ORIGIN' -o "$out/mole"
