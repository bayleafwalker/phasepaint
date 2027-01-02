#!/bin/sh
# Assemble a standalone Blood package using exactly the desktop interpreter.
set -eu
case "$1" in /*) work=$1 ;; *) work=$PWD/$1 ;; esac
kind=$2
case "$kind" in
  native) extra='sdk/blood/panorama.blood blood-native/life/indexed.blood sdk/blood/indexed.blood sdk/blood/take.blood blood-native/life/large.blood sdk/blood/large.blood'; link='' ;;
  # The native library's media half: its own package and archive member.
  media) extra=; link='' ;;
  wasm) extra=; link='common: Link { ld_flags: ["--export-memory"] },' ;;
  *) exit 2 ;;
esac
cd "$(dirname "$0")/../.."
mkdir -p "$work/src"
abi=experiments/living/lifeblood/abi.blood
set -- "$abi" $extra
# The native library adds its C-facing layer and the C functions it calls.
# The media package is that layer's shared helpers and sdk/blood/media.
lib=; imports=; name=life
if [ -n "$extra" ]; then
    lib=$(ls sdk/blood/lib/*.blood)
    imports=', "pp_*", "ppi_*", "ppk_*", "ppm_*", "malloc", "calloc", "realloc", "free", "memcpy", "memmove", "memset", "memcmp", "crc32", "blood_last_trap_code", "@indirect"'
elif [ "$kind" = media ]; then
    name=media
    set --
    lib="sdk/blood/lib/base.blood $(ls sdk/blood/media/*.blood)"
    imports=', "pp_*", "ppm_*", "ppi_*", "malloc", "calloc", "realloc", "free", "memcpy", "memmove", "memset", "memcmp", "crc32", "inflate*", "zlibVersion", "strlen", "blood_last_trap_code", "@indirect"'
fi
exports=$(awk -F '"' '/^@export\("[a-z_]+"\)$/ {printf "%s\"%s\"",sep,$2; sep=", "} END {if(!sep) exit 1}' "$@" $lib)
cat > "$work/package.blood" <<PACKAGE
Package {
    name: "$name",
    caps: [],
    ffi: Ffi {
        symbols: [$exports$imports],
        $link
    },
}
PACKAGE

if [ "$name" = media ]; then
    for f in $lib; do cp "$f" "$work/src/"; done
    exit 0
fi

# Desktop and SDK use different index layouts. The SDK needs 64 layer
# offsets, 64 active pose numbers and the playback rate.
{
  echo 'namespace life'
  cat blood-native/life/kernel.blood
  echo 'priv const RATE: u64 = 128'
  echo 'priv const TABLE: u64 = 129'
  cat blood-native/life/program.blood blood-native/life/transport.blood "$@"
} > "$work/src/life.blood"
for f in $lib; do cp "$f" "$work/src/"; done
# With the host layer in the same module, Blood stops inlining the fill of the
# damage cells, which costs every retained draw about 10%. Ask for it here: the
# source also builds the web player, which must not change.
if [ -n "$extra" ]; then
    sed -i 's/^priv fn fill_ink(/@inline(always)\n&/' "$work/src/life.blood"
    grep -B1 '^priv fn fill_ink(' "$work/src/life.blood" | grep -q '^@inline(always)$'
fi
