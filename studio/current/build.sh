#!/bin/sh
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/src"
cat > "$work/package.blood" <<'PACKAGE'
Package {
    name: "current",
    caps: [],
    ffi: Ffi {
        symbols: ["sample", "ink", "current_phase"],
        common: Link { ld_flags: ["--export-memory"] },
    },
}
PACKAGE
{
    echo 'namespace current'
    cat ../../blood-native/life/flow.blood
    cat solo.blood
    cat <<'ABI'
@export("ink")
pub fn ink(color: u32, slot: u32) -> u32 {
    if slot >= 1024 { return 0 }
    flow_ink(color,slot.to_u64())
}

@export("sample")
pub fn sample(ms: u64, clock: u32, seed: u32, strength: u32, hz: u32) -> u64 {
    if ms >= 9007199254740992 || clock >= 64 || strength > 100 || hz == 0 || hz > 1000 {
        return 9007199254740992
    }
    flow_tick(ms,clock.to_u64(),seed.to_u64(),strength.to_u64(),hz.to_u64())
}
ABI
} > "$work/src/current.blood"
(cd "$work"; blood build current --target wasm32 --release --emit cdylib --opt z -o current.wasm)
install -m 644 "$work/current.wasm" current.wasm
