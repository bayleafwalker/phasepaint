#!/bin/sh
# Build the complete SDK in isolation. Leave the developer's out/ alone.
set -eu
umask 022
if [ "$#" != 1 ]; then
    echo "Usage: $0 destination.tar.gz" >&2
    exit 2
fi
dest=$(realpath -m -- "$1")
tmp=$(mktemp -d)
tmp=$(realpath "$tmp")
trap 'rm -rf "$tmp"' EXIT
cd "$(dirname "$0")"
out="$tmp/build"
root="$tmp/root"
PP_BUILD_DIR="$out" PP_DECODED_ONLY=0 PP_VERSIONED=1 ./build.sh
mkdir -p "$root/lib/pkgconfig" "$root/include/phasepaint" "$root/bin" \
    "$root/share/phasepaint" "$root/share/licenses/phasepaint"
install -m 644 "$out"/*.h "$root/include/phasepaint/"
install -m 644 "$out/libphasepaint.a" "$root/lib/"
install -m 755 "$out/libphasepaint.so" "$root/lib/libphasepaint.so.1"
ln -s libphasepaint.so.1 "$root/lib/libphasepaint.so"
install -m 644 ../../LICENSE ../../BLOOD-LICENSE.txt "$root/share/licenses/phasepaint/"
install -m 644 mole.c USING.md "$root/share/phasepaint/"
version=$(sed -n 's/^Version: //p' "$out/phasepaint.pc")
cat > "$root/lib/pkgconfig/phasepaint.pc" <<'PC'
prefix=${pcfiledir}/../..
libdir=${prefix}/lib
includedir=${prefix}/include/phasepaint

Name: Phasepaint
Description: Headless Lifeblood program decoder
Libs: -L${libdir} -lphasepaint
Libs.private: -pthread -lm -lz
Cflags: -I${includedir}
PC
printf 'Version: %s\n' "$version" >> "$root/lib/pkgconfig/phasepaint.pc"
if [ "${PP_PORTABLE_LINUX:-0}" = 1 ]; then
    # Dynamic SDK and standalone tool use separate libc targets.
    ./linux-runtime.sh "$tmp"
else
    # Pass the link input by relative path so compiler wrappers cannot
    # append a temporary build directory to the installed search path.
    (
        cd "$root"
        "${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror share/phasepaint/mole.c \
            -Iinclude/phasepaint -Wl,./lib/libphasepaint.so -Wl,-rpath,'$ORIGIN/../lib' \
            -o bin/phasepaint-render
    )
fi
# Only package the public installation tree. Normalise tar ownership and dates.
tar --mode='a-s' --sort=name --owner=0 --group=0 --numeric-owner --mtime="@${SOURCE_DATE_EPOCH:-0}" \
    -C "$root" -cf "$tmp/sdk.tar" bin include lib share
gzip -n -9 "$tmp/sdk.tar"
cp "$tmp/sdk.tar.gz" "$dest"
