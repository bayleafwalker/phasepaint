#!/usr/bin/env bash
# Keep the Wayland client on a private virtual output. Never use a desktop socket.
set -eu
cd "$(dirname "$0")"
private=$(mktemp -d)
trap 'rm -f "$private/passed"; rmdir "$private" 2>/dev/null || true' EXIT
unset DISPLAY WAYLAND_SOCKET WAYLAND_DISPLAY
export XDG_RUNTIME_DIR="$private" HEADED=1
task=presentation.cjs
height=1560
if [[ ${1:-} == --layers ]]; then height=1800; task=../../sdk/bench-layer-canvas.mjs; shift; set -- --zoom --display "$@"; fi
if [[ ${1:-} == --energy ]]; then task=energy.cjs; shift; fi
"${WESTON:-weston}" --backend=headless --shell=kiosk --renderer=gl \
  --width=3440 --height="$height" --refresh-rate=144000 --no-config --idle-time=0 \
  --socket=phase-display -- sh -c 'node "$@" && touch "$XDG_RUNTIME_DIR/passed"' check "$task" "$@"
# Some compositors exit successfully even if the client failed.
test -f "$private/passed"
