#!/usr/bin/env bash
# Linux x86-64 -> Linux AArch64. Only the guest runs under QEMU.
set -euo pipefail
cd "$(dirname "$0")"
d=$(mktemp -d)
d=$(realpath "$d")
trap 'rm -rf "$d"' EXIT
ulimit -c 0
if [[ -n ${PP_ARM_PATHS:-} ]]; then
    cp "$PP_ARM_PATHS" "$d/paths"
else
    nix eval --raw --impure --expr '
      let root = builtins.toString ../..;
          pkgs = (builtins.getFlake root).inputs.nixpkgs.legacyPackages.aarch64-linux;
      in with pkgs; builtins.concatStringsSep "\n" (map toString
            [glibc glibc.dev zlib zlib.dev stdenv.cc.cc.lib]) + "\n"' >"$d/paths"
    mapfile -t roots < "$d/paths"
    nix-store --realise "${roots[@]}" >/dev/null
fi
# Select by content. Nix can return the outputs in any order.
while read -r path; do
    if [[ -e $path/lib/ld-linux-aarch64.so.1 ]]; then c=$path/lib; fi
    if [[ -e $path/include/stdlib.h ]]; then headers=$path/include; fi
    if [[ -e $path/lib/libz.so.1 ]]; then z=$path/lib; fi
    if [[ -e $path/include/zlib.h ]]; then zh=$path/include; fi
    if [[ -e $path/lib/libgcc_s.so.1 ]]; then g=$path/lib; fi
done <"$d/paths"
../blood/assemble.sh "$d/package" native
(cd "$d/package"
 HOME="$d" XDG_CACHE_HOME="$d/cache" blood build life --target aarch64-unknown-linux-gnu \
    --release --emit staticlib --emit-header abi.h -o liblife.a)
../blood/assemble.sh "$d/media" media
(cd "$d/media"
 HOME="$d" XDG_CACHE_HOME="$d/cache" blood build media --target aarch64-unknown-linux-gnu \
    --release --emit staticlib -o libmedia.a
 # Both libraries carry the Blood runtime: keep only the API of this one.
 ld.lld -r --force-group-allocation -o combined.o --whole-archive libmedia.a --no-whole-archive
 "${LLVM_OBJCOPY:-llvm-objcopy}" --wildcard --keep-global-symbol='pp_*' combined.o ../media.o)
# panorama.c wants the kernel declarations only.
sed -i '/^extern [^(]*[ *]pp[ik]\?_[a-z_]*(/d' "$d/package/abi.h"
# Avoid injecting the build machine's glibc through the Nix compiler wrapper.
cc=${CLANG:-clang}
orig=$(dirname "$(command -v "$cc")")/../nix-support/orig-cc
if [[ -f $orig ]]; then cc=$(cat "$orig")/bin/clang; fi
hosts=(check-media check-request check-panorama check-take check-backup mole)
for f in panorama "${hosts[@]}"; do
    "$cc" --target=aarch64-unknown-linux-gnu -I"$d/package" -isystem "$headers" -isystem "$zh" \
        -std=c11 -O2 -Wall -Wextra -Werror -fPIC -ffp-contract=off -fno-math-errno \
        -c "$f.c" -o "$d/$f.o"
done
(
    cd "$d"
    echo 'PHASEPAINT_1 { global: pp_*; local: *; };' > exports.map
    ld.lld -shared --gc-sections -z defs --version-script=exports.map -o libphasepaint.so \
        panorama.o media.o --whole-archive package/liblife.a --no-whole-archive "$c/libc_nonshared.a" \
        -rpath "$c:$z:$g" "$c/libc.so.6" "$c/libm.so.6" "$g/libgcc_s.so.1" "$z/libz.so.1"
    readelf -h libphasepaint.so | grep -E 'Machine:.*AArch64'
    for f in "${hosts[@]}"; do
        ld.lld -pie --dynamic-linker "$c/ld-linux-aarch64.so.1" -rpath "\$ORIGIN:$c" \
            -o "$f.arm" "$c/Scrt1.o" "$c/crti.o" "$f.o" -L. -lphasepaint "$c/libc.so.6" "$c/crtn.o"
        printf '#!/bin/sh\nexec qemu-aarch64 "$0.arm" "$@"\n' > "$f"
        chmod +x "$f"
    done
)
gzip -dc ../../experiments/living/lifeblood/programs/north-mole.qfp.gz > "$d/north-mole.lfb"
PYTHONPATH=../../blood-native/transport python3 -B -c '
from pathlib import Path
import sys
from lfd import transform
p = Path(sys.argv[1])
p.with_suffix(".lfd").write_bytes(transform(p.read_bytes()))
' "$d/north-mole.lfb"
export PP_CHECK_DIR="$d"
(cd ../.. && PLAYER="$d/mole" PP_BACKUP_CHECK="$d/check-backup" node sdk/check-gallery-archive.mjs)
if [[ ${1:-} == --backup ]]; then exit 0; fi
echo 'ARM64 timed requests, deadlines and malformed takes under QEMU'
(cd ../.. && PLAYER="$d/mole" node sdk/check-take.mjs)
for suite in media request independent indexed indexed-time compact panorama; do
    echo "ARM64 $suite"
    node "check-$suite.mjs" "$d"
done
