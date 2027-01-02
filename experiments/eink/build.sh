#!/bin/sh
# ./build.sh OUTDIR [exe|lib|test|mcu]  assembles the Blood package in OUTDIR.
#   exe  the planner and device stand-in, OUTDIR/eink
#   lib  the core alone as a static library with its C header
#   test the core's Blood tests
#   mcu  ARM and RISC-V objects from the core's Blood source, with sizes
set -eu
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
mkdir -p "$1"
out=$(cd "$1" && pwd)
what=${2:-exe}
pkg() { nix build --inputs-from "$root" "nixpkgs#$1" --no-link --print-out-paths | grep -v -e '-man$' -e '-dev$' -e '-lib$' -e '-info$' | head -1; }
blood=${BLOOD:-$(command -v blood || nix build "$root#blood.compiler" --no-link --print-out-paths | head -1)/bin/blood}
export BLOOD_CC="${BLOOD_CC:-$(pkg clang)/bin/clang}"

# The player's kernel, program validator and edge_wait, unedited.
core() {
    echo 'namespace eink'
    cat "$root/blood-native/life/kernel.blood"
    echo 'priv const RATE: u64 = 128'
    echo 'priv const TABLE: u64 = 129'
    cat "$root/blood-native/life/program.blood"
    sed -n '/^priv fn edge_wait/,/^}/p' "$root/blood-native/src/phasepaint.blood"
    cat "$here/blood/core.blood"
}
package() { # directory, ffi line
    mkdir -p "$1/src"
    printf 'Package {\n    name: "eink",\n    caps: [.Env, .Fs, .Stdio],\n    %s\n}\n' "$2" > "$1/package.blood"
}
symbols='ffi: Ffi { symbols: ["pp_bytes", "pp_open", "pp_update", "pp_row"] },'
work=$(mktemp -d)
cache=$(mktemp -d)
trap 'rm -rf "$work" "$cache"' EXIT

case $what in
exe|test)
    package "$work" ''
    core > "$work/src/eink.blood"
    for f in "$here"/blood/cli/*.blood; do cat "$f" >> "$work/src/eink.blood"; done
    if [ "$what" = exe ]; then
        (cd "$work" && "$blood" build eink.main --release -o "$out/eink")
    else
        cp "$here/blood/core_tests.blood" "$work/src/eink_tests.blood"
        (cd "$work" && "$blood" test src/eink_tests.blood)
    fi ;;
lib)
    package "$work" "$symbols"
    { core; cat "$here/blood/abi.blood"; } > "$work/src/eink.blood"
    (cd "$work" && "$blood" build eink --release --emit staticlib --emit-header "$out/eink.h" -o "$out/libeink.a") ;;
mcu)
    # Blood has no Cortex-M or ESP32 target. Build for wasm32 (also 32-bit
    # pointers), keep the LLVM IR that the compiler hands to clang, then compile
    # that IR for the microcontroller. mcu.sh does the second half.
    package "$work" "$symbols"
    { core; cat "$here/blood/abi.blood"; } > "$work/src/eink.blood"
    mkdir -p "$work/ir"
    printf '#!/bin/sh\nfor a in "$@"; do case "$a" in *.ll) cp "$a" "%s/ir/";; esac; done\nexec "%s" "$@"\n' "$work" "$BLOOD_CC" > "$work/cc"
    chmod +x "$work/cc"
    (cd "$work" && XDG_CACHE_HOME="$cache" BLOOD_CC="$work/cc" BLOOD_WASM_LD="$(pkg lld)/bin/wasm-ld" \
        "$blood" build eink --release --target wasm32 --emit cdylib --opt z -o "$out/eink.wasm")
    "$here/mcu.sh" "$work/ir" "$out" ;;
*) echo "unknown target $what" >&2; exit 2 ;;
esac
