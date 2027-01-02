#!/bin/sh
# Keep a painting on every monitor, for this user only. Run from a checkout.
#   wallpaper.sh [FILE.phasepaint]   install or change the painting, and start
#   wallpaper.sh --remove            stop and uninstall
set -eu
link=${XDG_STATE_HOME:-$HOME/.local/state}/phasepaint/player
unit=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/phasepaint-wallpaper.service
case "${1:-}" in
  --remove)
    systemctl --user disable --now phasepaint-wallpaper.service || true
    rm -f "$unit"
    systemctl --user daemon-reload
    exit ;;
  -*) echo "usage: $0 [FILE.phasepaint | --remove]" >&2; exit 2 ;;
esac
file=
painting=
if [ $# -gt 0 ]; then
  [ -f "$1" ] || { echo "No painting at $1" >&2; exit 1; }
  painting=$(realpath "$1")
  # systemd reads %, \, " and $ inside a quoted argument.
  file=" \"$(printf %s "$painting" | sed 's/[\\"]/\\&/g; s/%/%%/g; s/\$/$$/g')\""
fi
cd "$(dirname "$0")/../.."
mkdir -p "$(dirname "$link")" "$(dirname "$unit")"
# The link is a garbage collection root, so the player outlives nix-collect-garbage.
nix build .#blood --out-link "$link"
# Refuse a file the player cannot draw before replacing a working wallpaper.
# A large painting has no whole frame to seek, so it is opened for its events.
if [ -n "$painting" ]; then
  "$link/bin/phasepaint" "$painting" --seek demo 0 > /dev/null 2>&1 ||
    "$link/bin/phasepaint" "$painting" --events demo 0 > /dev/null
fi
cat > "$unit" <<UNIT
[Unit]
Description=Phasepaint wallpaper
PartOf=graphical-session.target
After=graphical-session.target
ConditionEnvironment=WAYLAND_DISPLAY

[Service]
ExecStart="$link/bin/phasepaint"$file --wallpaper
Restart=on-failure
RestartSec=5
Nice=5

[Install]
WantedBy=graphical-session.target
UNIT
systemctl --user daemon-reload
systemctl --user enable phasepaint-wallpaper.service
systemctl --user restart phasepaint-wallpaper.service
