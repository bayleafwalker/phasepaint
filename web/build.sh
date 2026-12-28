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
   symbols: ["layout","prepare","frame","atlas","inks"]
   common: Link { ld_flags: ["--export-memory"] }
 }
}
PKG
{
 echo 'namespace phasepaint'
 sed -n '/^priv const WIDTH:/,/^priv fn load(/{ /^priv fn load(/!p; }' ../blood-native/src/phasepaint.blood
 cat exports.blood
} >"$work/src/phasepaint.blood"
(cd "$work"; blood build phasepaint --target wasm32 --release --emit cdylib --opt z -o runtime.wasm)
install -m 644 "$work/runtime.wasm" runtime.wasm
