#!/bin/sh
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
../../../sdk/blood/assemble.sh "$work" wasm
(cd "$work"; blood build life --target wasm32 --release --emit cdylib --opt z --lto full -o life.wasm)
if [ -z "${WASM_OPT:-}" ]; then
    if command -v wasm-opt >/dev/null; then
        WASM_OPT=wasm-opt
    else
        binaryen=$(cd ../../.. && nix build --no-link --print-out-paths --impure --expr '(builtins.getFlake (builtins.toString ./.)).inputs.nixpkgs.legacyPackages.${builtins.currentSystem}.binaryen')
        WASM_OPT=$binaryen/bin/wasm-opt
    fi
fi
"$WASM_OPT" "$work/life.wasm" -Oz --enable-bulk-memory --enable-sign-ext \
    --enable-nontrapping-float-to-int -o "$work/release.wasm"
install -m 644 "$work/release.wasm" life.wasm
