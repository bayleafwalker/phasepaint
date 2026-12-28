#!/bin/sh
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/src"
cat ../../engine/src/grain.blood bank.blood > "$work/src/grain.blood"
sed 's/"cycle"/"cycle","bank"/' ../../engine/package.blood > "$work/package.blood"
(cd "$work"; blood build grain --target wasm32 --release --emit cdylib --opt z -o bank.wasm)
install -m 644 "$work/bank.wasm" bank.wasm
