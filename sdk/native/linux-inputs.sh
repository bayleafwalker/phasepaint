#!/usr/bin/env bash
# Resolve the exact outputs once. Builds can reuse the list offline.
set -euo pipefail
cd "$(dirname "$0")"
paths=$(nix eval --impure --raw --expr '
  let root = builtins.toString ../..;
      p = (builtins.getFlake root).inputs.nixpkgs.legacyPackages.x86_64-linux;
  in with p.pkgsStatic; builtins.concatStringsSep "\n" (map toString [
    stdenv.cc.libc stdenv.cc.libc.dev stdenv.cc.libc.src
    zlib zlib.dev zlib.src p.glibc p.zlib
  ])')
mapfile -t roots <<<"$paths"
nix-store --realise "${roots[@]}" >/dev/null
printf '%s\n' "${roots[@]}"
