#!/bin/sh
set -eu
cd "$(dirname "$0")"
blood build grain --target wasm32 --release --emit cdylib --opt z -o ../blood.wasm
rustc --target wasm32-unknown-unknown -C linker=wasm-ld -C opt-level=z \
    -C panic=abort -C strip=symbols --crate-type cdylib grain.rs -o ../rust.wasm
chmod 644 ../blood.wasm ../rust.wasm
