#!/bin/sh
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/src"
cat > "$work/package.blood" <<'PACKAGE'
Package {
    name: "life",
    caps: [],
    ffi: Ffi {
        symbols: ["phase", "slot", "paint", "program_index", "program_draw", "program_events", "program_draw_phases", "program_events_phases", "program_stack"],
        common: Link { ld_flags: ["--export-memory"] },
    },
}
PACKAGE

# Keep the native phase kernel and the portable layer interpreter identical.
awk '
  BEGIN { print "namespace life" }
  /^\/\/ Lifeblood kernel\./ { starts++; printing=1 }
  printing { print }
  /^\/\/ End Lifeblood kernel\./ { ends++; printing=0 }
  END { if (starts!=1 || ends!=1 || printing) exit 1 }
' ../../../blood-native/src/phasepaint.blood > "$work/src/life.blood"
cat >> "$work/src/life.blood" <<'CONSTANTS'
priv const WIDTH: u64 = 1720
priv const HEIGHT: u64 = 720
priv const PERIOD: u64 = 384
priv const RATE: u64 = 128
priv const TABLE: u64 = 129
CONSTANTS
sed '/^\/\/ End portable program\./,$d' ../../../blood-native/life/program.blood >> "$work/src/life.blood"
cat ../../../blood-native/life/transport.blood >> "$work/src/life.blood"
cat abi.blood >> "$work/src/life.blood"
(cd "$work"; blood build life --target wasm32 --release --emit cdylib --opt z -o life.wasm)
install -m 644 "$work/life.wasm" life.wasm
