#!/bin/sh
# Assemble a standalone Blood package using exactly the desktop interpreter.
set -eu
case "$1" in /*) work=$1 ;; *) work=$PWD/$1 ;; esac
case "$2" in
  native) link='' ;;
  wasm) link='common: Link { ld_flags: ["--export-memory"] },' ;;
  *) exit 2 ;;
esac
cd "$(dirname "$0")/../.."
mkdir -p "$work/src"
abi=experiments/living/lifeblood/abi.blood
exports=$(awk -F '"' '/^@export\("[a-z_]+"\)$/ {printf "%s\"%s\"",sep,$2; sep=", "} END {if(!sep) exit 1}' "$abi")
cat > "$work/package.blood" <<PACKAGE
Package {
    name: "life",
    caps: [],
    ffi: Ffi {
        symbols: [$exports],
        $link
    },
}
PACKAGE

# Desktop and SDK use different index layouts. The SDK needs 64 layer
# offsets, 64 active pose numbers and the playback rate.
{
  echo 'namespace life'
  cat blood-native/life/kernel.blood
  echo 'priv const RATE: u64 = 128'
  echo 'priv const TABLE: u64 = 129'
  cat blood-native/life/program.blood blood-native/life/transport.blood "$abi"
} > "$work/src/life.blood"
