#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/src"
cat > "$work/package.blood" <<'PKG'
Package {
 name: "phasepaint"
 caps: []
 ffi: Ffi {
   symbols: ["layout","prepare","frame","atlas","q_atlas","inks","q_layout","q_lazy","q_index","q_unpack","q_chunk","q_draw","q_view","q_wake","q_compact","q_strip","q_dense"]
   common: Link { ld_flags: ["--export-memory"] }
 }
}
PKG
{
 echo 'namespace phasepaint'
 cat ../blood-native/life/kernel.blood
 cat ../blood-native/life/indexed.blood
 cat ../sdk/blood/indexed.blood
 cat exports.blood
} >"$work/src/phasepaint.blood"
(cd "$work"; blood build phasepaint --target wasm32 --release --emit cdylib --opt z -o runtime.wasm)
(cd "$work"; blood build phasepaint --target wasm32 --release --emit cdylib --opt 3 -o runtime-fast.wasm)
install -m 644 "$work/runtime.wasm" runtime.wasm
install -m 644 "$work/runtime-fast.wasm" runtime-fast.wasm
