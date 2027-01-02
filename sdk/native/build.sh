#!/bin/sh
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
work=$tmp/package
trap 'rm -rf "$tmp"' EXIT
export HOME=$tmp XDG_CACHE_HOME=$tmp/cache
out=${PP_BUILD_DIR:-out}
mkdir -p "$out"
# PP_SANITIZE=1 instruments the static library for the checks.
blood_sanitize= c_sanitize=
if [ "${PP_SANITIZE:-0}" = 1 ]; then
    blood_sanitize=--asan
    c_sanitize='-O1 -g -fsanitize=address,undefined -fno-sanitize-recover=all'
fi
../blood/assemble.sh "$work" native
(cd "$work"; blood build life --release $blood_sanitize --emit staticlib --emit-header abi.h -o liblife.a)
cc=${CC:-clang}
# panorama.c wants the kernel declarations only.
sed -i '/^extern [^(]*[ *]pp[ik]\?_[a-z_]*(/d' "$work/abi.h"
"$cc" -std=c11 -O2 -Wall -Wextra -Werror -fPIC -ffp-contract=off -fno-math-errno $c_sanitize -I"$work" -c panorama.c -o "$work/pn.o"
# Hide every generated Blood helper, including generic names like "phase",
# in both the static archive and the shared object.
"$cc" -nostdlib -r -o "$work/combined.o" "$work/pn.o" -Wl,--whole-archive "$work/liblife.a" -Wl,--no-whole-archive
objcopy --wildcard --keep-global-symbol='pp_*' --keep-global-symbol='ppm_*' "$work/combined.o" "$work/phasepaint.o"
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
    # Media is a second archive member, so only its users need zlib.
    ../blood/assemble.sh "$work/media" media
    (cd "$work/media"; blood build media --release $blood_sanitize --emit staticlib -o libmedia.a)
    "$cc" -nostdlib -r -Wl,--force-group-allocation -o "$work/media/combined.o" -Wl,--whole-archive "$work/media/libmedia.a" -Wl,--no-whole-archive
    objcopy --wildcard --keep-global-symbol='pp_*' "$work/media/combined.o" "$work/media.o"
    set -- "$@" "$work/media.o"
fi
ar rcs "$work/libphasepaint.a" "$@"
cp "$work/libphasepaint.a" "$out/"
if [ "${PP_SANITIZE:-0}" = 1 ]; then exit 0; fi
echo 'PHASEPAINT_1 { global: pp_*; local: *; };' > "$work/exports.map"
soname=
if [ "${PP_VERSIONED:-0}" = 1 ]; then
    soname=-Wl,-soname,libphasepaint.so.1
fi
"$cc" -shared -pthread -Wl,--gc-sections -Wl,-z,defs -Wl,--version-script="$work/exports.map" $soname \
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
