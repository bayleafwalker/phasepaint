#!/usr/bin/env bash
# Build the same Blood player with an isolated viewport entry point.
set -euo pipefail
out=$(realpath -m "${1:?output binary path required}")
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp wallpaper.h ../sdk/native/package-internal.h ../sdk/native/strings-json.h "$tmp"
sed 's/, "wallpaper.c", "layer-shell.c"//; s/"wayland-client", //' package.blood > "$tmp/package.blood"
{ echo '#define PP_NO_WALLPAPER'; cat platform.c; } > "$tmp/platform.c"
mkdir "$tmp/src"
{
  sed 's/^        run(std.os.args())$/        viewport_run(std.os.args())/' src/phasepaint.blood
  cat life/*.blood viewport/viewport.blood viewport/runner.blood
} > "$tmp/src/phasepaint.blood"
grep -q 'viewport_run(std.os.args())' "$tmp/src/phasepaint.blood"
cd "$tmp"
blood build --release -o "$out"
