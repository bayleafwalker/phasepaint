#!/bin/sh
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
../../../sdk/blood/assemble.sh "$work" wasm
(cd "$work"; blood build life --target wasm32 --release --emit cdylib --opt z --lto full -o life.wasm)
install -m 644 "$work/life.wasm" life.wasm
