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
        symbols: ["phase", "slot", "paint"],
        common: Link { ld_flags: ["--export-memory"] },
    },
}
PACKAGE

# Only the two pure functions cross the native/WebAssembly boundary.
awk '
  BEGIN { print "namespace life" }
  /^\/\/ Lifeblood kernel\./ { starts++; printing=1 }
  printing { print }
  /^\/\/ End Lifeblood kernel\./ { ends++; printing=0 }
  END { if (starts!=1 || ends!=1 || printing) exit 1 }
' ../../../blood-native/src/phasepaint.blood > "$work/src/life.blood"
cat abi.blood >> "$work/src/life.blood"
(cd "$work"; blood build life --target wasm32 --release --emit cdylib --opt z -o life.wasm)
install -m 644 "$work/life.wasm" life.wasm
