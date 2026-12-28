#!/bin/sh
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/src"
cp mix.blood "$work/src/"
cat > "$work/package.blood" <<'PKG'
Package {
 name: "mix"
 caps: []
 ffi: Ffi {
   symbols: ["mix32"]
   common: Link { ld_flags: ["--export-memory"] }
 }
}
PKG
(cd "$work"; blood build mix --target wasm32 --release --emit cdylib --opt z -o blood.wasm)
rustc --target wasm32-unknown-unknown -C linker=wasm-ld -C opt-level=z \
    -C panic=abort -C strip=symbols --crate-type cdylib mix.rs -o "$work/rust.wasm"
node mix-parity.cjs "$work" "$@"
