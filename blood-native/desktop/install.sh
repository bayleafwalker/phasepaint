#!/bin/sh
# Open .phasepaint files with the player on a double click, for this user only.
# Run from a checkout. --remove undoes it.
set -eu
data=${XDG_DATA_HOME:-$HOME/.local/share}
link=${XDG_STATE_HOME:-$HOME/.local/state}/phasepaint/player
case "${1:-}" in
  --remove)
    rm -f "$data/applications/phasepaint.desktop" "$data/mime/packages/phasepaint.xml" \
      "$data/icons/hicolor/scalable/apps/phasepaint.svg" "$link" ;;
  '')
    cd "$(dirname "$0")/../.."
    mkdir -p "$(dirname "$link")" "$data/applications" "$data/mime/packages" "$data/icons/hicolor/scalable/apps"
    # The link is a garbage collection root, so the player outlives nix-collect-garbage.
    nix build .#blood --out-link "$link"
    sed "s|^Exec=phasepaint|Exec=\"$link/bin/phasepaint\"|" "$link/share/applications/phasepaint.desktop" > "$data/applications/phasepaint.desktop"
    install -m 644 "$link/share/mime/packages/phasepaint.xml" "$data/mime/packages/phasepaint.xml"
    install -m 644 "$link/share/icons/hicolor/scalable/apps/phasepaint.svg" "$data/icons/hicolor/scalable/apps/phasepaint.svg" ;;
  *) echo "usage: $0 [--remove]" >&2; exit 2 ;;
esac
for tool in update-mime-database update-desktop-database; do
  command -v "$tool" >/dev/null || PATH=$PATH:$(nix build --no-link --print-out-paths nixpkgs#shared-mime-info nixpkgs#desktop-file-utils | sed 's|$|/bin|' | paste -sd:)
done
update-mime-database "$data/mime"
update-desktop-database "$data/applications"
