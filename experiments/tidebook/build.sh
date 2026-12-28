#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/src"
cp time.blood "$work/src/almanac.blood"
cat > "$work/package.blood" <<'PKG'
Package {
 name: "almanac"
 caps: []
 ffi: Ffi {
   symbols: ["shoot","bloom"]
   common: Link { ld_flags: ["--export-memory"] }
 }
}
PKG
(cd "$work"; blood build almanac --target wasm32 --release --emit cdylib --opt z -o time.wasm)
install -m 644 "$work/time.wasm" time.wasm
