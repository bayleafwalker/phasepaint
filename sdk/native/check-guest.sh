#!/usr/bin/env bash
# Called in the client fixture directory after extraction.
set -euo pipefail
reader=$1
src=$(realpath "$(dirname "$0")")
mapfile -t inputs < "$PP_LINUX_INPUTS"
c=${inputs[0]}/lib
arch=${PP_LINUX_ARCH:-x86_64}
machine=()
builtins=()
console=ttyS0
case "$arch" in
    x86_64) ;;
    aarch64)
        machine=(-machine virt)
        console=ttyAMA0
        builtins=("${inputs[10]}/lib/linux/libclang_rt.builtins-aarch64.a") ;;
    *) exit 2 ;;
esac
cc=${CLANG:-clang}
orig=$(dirname "$(command -v "$cc")")/../nix-support/orig-cc
if [[ -f $orig ]]; then cc=$(cat "$orig")/bin/clang; fi
mkdir guest
cp "$reader" guest/reader
cp *.pp *.pr *.events *.rgba guest/
touch guest/phasepaint-test-guest
"$cc" --target="$arch-unknown-linux-musl" -isystem "${inputs[1]}/include" -std=c11 -O2 \
    -Wall -Wextra -Werror -c "$src/guest-init.c" -o init.o
ld.lld -static -s -o guest/init "$c/crt1.o" "$c/crti.o" init.o "$c/libc.a" "${builtins[@]}" "$c/crtn.o"
if [[ ${INJECT_GUEST_PIXEL:-0} == 1 ]]; then
    python3 -c 'from pathlib import Path; p=Path("guest/lfb-288.rgba"); b=bytearray(p.read_bytes()); b[0]^=1; p.write_bytes(b)'
fi
(cd guest && find . -print0 | cpio --null -o -H newc --owner=0:0) > guest.cpio
timeout 120 "qemu-system-$arch" "${machine[@]}" -accel tcg -cpu max -m 256M -nodefaults -display none \
    -serial stdio -no-reboot -nic none -kernel "$PP_GUEST_KERNEL" -initrd guest.cpio \
    -append "console=$console quiet panic=1 rdinit=/init" | tee guest.log
grep -q "^Replay guest $arch " guest.log
grep -q '^Phasepaint guest matched 10/10 requests' guest.log
