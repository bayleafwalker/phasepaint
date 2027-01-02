#!/bin/sh
# ./build.sh OUTDIR  builds the native device stand-in (uses nixpkgs gcc if there is no cc).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
cc=${CC:-cc}
command -v "$cc" >/dev/null || cc=$(nix build nixpkgs#gcc --no-link --print-out-paths | grep -v -- -man | head -1)/bin/gcc
"$cc" -std=c99 -D_XOPEN_SOURCE=600 -O2 -Wall -Wextra -Werror "$here/core.c" "$here/host.c" -o "$1/host"
