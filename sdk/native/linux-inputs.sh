#!/usr/bin/env bash
# Resolve the exact outputs once. Builds can reuse the list offline.
set -euo pipefail
cd "$(dirname "$0")"
export PP_LINUX_ARCH=${PP_LINUX_ARCH:-x86_64}
case "$PP_LINUX_ARCH" in x86_64|aarch64) ;; *) echo 'Unsupported Linux target' >&2; exit 2 ;; esac
paths=$(nix eval --impure --raw --expr '
  let root = builtins.toString ../..;
      arch = builtins.getEnv "PP_LINUX_ARCH";
      p = (builtins.getFlake root).inputs.nixpkgs.legacyPackages."${arch}-linux";
  in with p.pkgsStatic; builtins.concatStringsSep "\n" (map toString ([
    stdenv.cc.libc stdenv.cc.libc.dev stdenv.cc.libc.src
    zlib zlib.dev zlib.src p.glibc p.zlib
  ] ++ p.lib.optionals (arch == "aarch64") [p.glibc.dev p.zlib.dev p.llvmPackages.compiler-rt]))')
mapfile -t roots <<<"$paths"
nix-store --realise "${roots[@]}" >/dev/null
printf '%s\n' "${roots[@]}"
