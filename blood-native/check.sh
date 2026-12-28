#!/usr/bin/env bash
# Compare every byte, including clipping and texture damage. Never store frames.
set -euo pipefail
cd "$(dirname "$0")/.."
blood=$(nix build --no-link --print-out-paths .#blood)
reference=$(nix build --no-link --print-out-paths .#reference)
for scene in demo; do
  "$blood/bin/phasepaint" --stream "$scene" |
    "$reference/bin/phasepaint" --compare "$scene"
done
