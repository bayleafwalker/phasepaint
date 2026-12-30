#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
python3 - "$tmp/plate.h" <<'PY'
from pathlib import Path
import json,sys
source=Path('../../experiments/giga/plate.frag').read_text()
Path(sys.argv[1]).write_text('static const char plate[]='+json.dumps(source)+';\n')
PY
cc=${CC:-cc}
if ! command -v "$cc" >/dev/null; then cc=clang; fi
flags=()
if command -v pkg-config >/dev/null && pkg-config --exists egl glesv2; then
    read -ra flags <<< "$(pkg-config --cflags --libs egl glesv2)"
elif [[ -d /nix/store ]]; then
    for pc in /nix/store/*-libglvnd-*-dev/lib/pkgconfig/egl.pc; do
        [[ -f "$pc" ]] || continue
        lib=$(sed -n 's/^libdir=//p' "$pc")
        [[ -e "$lib/libGLESv2.so" ]] || continue
        flags=(-I"$(sed -n 's/^includedir=//p' "$pc")" -L"$lib" -Wl,-rpath,"$lib")
        break
    done
fi
if ! echo '#include <zlib.h>' | "$cc" -E -x c - >/dev/null 2>&1; then
    for pc in /nix/store/*-zlib-*-dev/share/pkgconfig/zlib.pc; do
        [[ -f "$pc" ]] || continue
        inc=$(sed -n 's/^includedir=//p' "$pc")
        lib=$(sed -n 's/^sharedlibdir=//p' "$pc")
        [[ -f "$inc/zlib.h" && -f "$lib/libz.so" ]] || continue
        flags+=("-I$inc" "-L$lib" -Wl,-rpath,"$lib")
        break
    done
fi
"$cc" -std=c11 -O2 -ffp-contract=off -Wall -Wextra -Werror -I"$tmp" night.c record.c main.c "${flags[@]}" -lEGL -lGLESv2 -lz -lm -o night-mail
