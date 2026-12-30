#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
repo=$(realpath ../..)
work=$(mktemp -d /tmp/phasepaint-install.XXXXXXXX)
trap 'rm -rf "$work"' EXIT
export TMPDIR="$work"
./package.sh "$work/sdk.tar.gz"
./package.sh "$work/second.tar.gz"
cmp "$work/sdk.tar.gz" "$work/second.tar.gz"
mkdir "$work/initial" "$work/client"
tar -xzf "$work/sdk.tar.gz" -C "$work/initial"
mv "$work/initial" "$work/relocated"
PYTHONPATH=../../blood-native/transport python3 -B -c '
from pathlib import Path
from lfd import transform
import sys,gzip
b = gzip.decompress(Path("../../experiments/living/lifeblood/programs/north-mole.qfp.gz").read_bytes())
Path(sys.argv[1]).write_bytes(transform(b))
' "$work/client/sample.lfd"
node check-package.mjs "$work/client"

cp check-client.cpp "$work/client/"
cd "$work/client"
prefix="$work/relocated"
unset LD_LIBRARY_PATH LD_PRELOAD CPATH C_INCLUDE_PATH LIBRARY_PATH PKG_CONFIG_PATH
export PKG_CONFIG_LIBDIR="$prefix/lib/pkgconfig"
pc=${PKG_CONFIG:-pkg-config}
if ! command -v "$pc" >/dev/null; then pc=pkgconf; fi
cc=${CC:-clang}
reader="$prefix/bin/phasepaint-render"
lib="$prefix/lib/libphasepaint.so.1"
readelf -d "$reader" > dynamic
grep -Fq 'Shared library: [libphasepaint.so.1]' dynamic
grep -Fq '$ORIGIN/../lib' dynamic
if grep -F -e "$repo" -e "$work" dynamic; then exit 1; fi
cp "$prefix/share/phasepaint/mole.c" .
"$cc" -std=c11 -Wall -Werror mole.c $("$pc" --cflags --libs phasepaint) \
    -Wl,-rpath,"$prefix/lib" -o shared
# Use the archive explicitly. pkg-config --static alone can still choose the .so.
flags=($("$pc" --static --libs phasepaint))
if ! echo '#include <zlib.h>' | "$cc" -E -x c - >/dev/null 2>&1; then
    for path in /nix/store/*-zlib-*-dev/share/pkgconfig/zlib.pc; do
        [[ -f $path ]] || continue
        z=$(sed -n 's/^sharedlibdir=//p' "$path")
        [[ -f $z/libz.so ]] || continue
        flags=("-L$z" "-Wl,-rpath,$z" "${flags[@]}")
        break
    done
fi
"$cc" -std=c11 -Wall -Werror mole.c $("$pc" --cflags phasepaint) \
    "${flags[@]/#-lphasepaint/$prefix/lib/libphasepaint.a}" -o archive
verify(){
    for record in *.pr; do
        base=${record%.pr}
        "$1" "${base%-*}.pp" --request "$record" > actual 2> events
        cmp "$base.rgba" actual
        cmp "$base.events" events
    done
    status=0
    "$1" pn.pp --request lfb-288.pr > bad 2> error || status=$?
    [[ $status == 2 && ! -s bad ]]
    grep -q 'mismatched edition' error
}
"${CXX:-clang++}" -std=c++17 -Wall -Werror check-client.cpp $("$pc" --cflags --libs phasepaint) \
    -Wl,-rpath,"$prefix/lib" -o external
for record in *.pr; do
    base=${record%.pr}
    ./external "${base%-*}.pp" "$record" > actual 2> schedule
    cmp "$base.rgba" actual
    cmp "$base.schedule" schedule
done
echo 'C++ host matched 10 padded views, events and both wake deadlines'
verify "$reader"
verify ./shared
mv "$lib" "$work/withheld"
if "$reader" lfb.pp 288 > bad 2> error; then exit 1; fi
grep -q libphasepaint.so.1 error
verify ./archive
echo 'Relocated CLI, shared client and archive client matched 30 saved frames and events'
