#!/bin/sh
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
work=$tmp/package
trap 'rm -rf "$tmp"' EXIT
export HOME=$tmp XDG_CACHE_HOME=$tmp/cache
mkdir -p out
../blood/assemble.sh "$work" native
(cd "$work"; blood build life --release --emit staticlib --emit-header abi.h -o liblife.a)
cc=${CC:-clang}
"$cc" -std=c11 -O2 -Wall -Wextra -Werror -fPIC -I"$work" -c phasepaint.c -o "$work/api.o"
"$cc" -std=c11 -O2 -Wall -Wextra -Werror -fPIC -ffp-contract=off -fno-math-errno -I"$work" -c panorama.c -o "$work/pn.o"
# Hide every generated Blood helper, including generic names like "phase",
# in both the static archive and the shared object.
"$cc" -nostdlib -r -o "$work/combined.o" "$work/api.o" "$work/pn.o" "$work/liblife.a"
objcopy --wildcard --keep-global-symbol='pp_*' "$work/combined.o" "$work/phasepaint.o"
ar rcs out/libphasepaint.a "$work/phasepaint.o"
echo 'PHASEPAINT_1 { global: pp_*; local: *; };' > "$work/exports.map"
"$cc" -shared -pthread -Wl,-z,defs -Wl,--version-script="$work/exports.map" -o out/libphasepaint.so "$work/phasepaint.o" -lm
cp phasepaint.h panorama.h out/
cat > out/phasepaint.pc <<'PC'
prefix=${pcfiledir}
Name: Phasepaint
Description: Headless Lifeblood program decoder
Version: 0.1.0
Libs: -L${prefix} -lphasepaint
Libs.private: -pthread -lm
Cflags: -I${prefix}
PC
"$cc" -std=c11 -Wall -Wextra -Werror mole.c -Lout -lphasepaint -Wl,-rpath,'$ORIGIN' -o out/mole
