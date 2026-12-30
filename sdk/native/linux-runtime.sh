#!/usr/bin/env bash
# Called by package.sh after staging the development archive and headers.
set -euo pipefail
[[ $(uname -sm) == 'Linux x86_64' ]] || { echo "Requires Linux x86-64" >&2; exit 1; }
d=$1
root=$d/root
if [[ -z ${PP_LINUX_INPUTS:-} ]]; then
    ./linux-inputs.sh > "$d/paths"
    PP_LINUX_INPUTS=$d/paths
fi
mapfile -t inputs < "$PP_LINUX_INPUTS"
[[ ${#inputs[@]} == 8 ]]
musl=${inputs[0]}/lib
libc=${inputs[6]}/lib
notices=$root/share/licenses/phasepaint
tar -xOzf "${inputs[2]}" --wildcards 'musl-*/COPYRIGHT' > "$notices/musl.txt"
tar -xOzf "${inputs[5]}" --wildcards --no-wildcards-match-slash 'zlib-*/LICENSE' > "$notices/zlib.txt"

# Keep the C SDK on the glibc ABI. Resolve only by SONAME at run time.
echo 'PHASEPAINT_1 { global: pp_*; local: *; };' > "$d/exports.map"
ld.lld -shared -z defs --version-script="$d/exports.map" --soname=libphasepaint.so.1 \
    -o "$root/lib/libphasepaint.so.1" --whole-archive "$root/lib/libphasepaint.a" \
    --no-whole-archive "$libc/libc_nonshared.a" "$libc/libc.so.6" "$libc/libm.so.6" \
    "${inputs[7]}/lib/libz.so.1"

# Build the CLI separately. Blood and its host must agree on the libc ABI.
../blood/assemble.sh "$d/musl" native
(cd "$d/musl"
 HOME="$d" XDG_CACHE_HOME="$d/cache" blood build life --target x86_64-unknown-linux-musl \
    --release --emit staticlib --emit-header abi.h -o liblife.a)
cc=${CLANG:-clang}
orig=$(dirname "$(command -v "$cc")")/../nix-support/orig-cc
if [[ -f $orig ]]; then cc=$(cat "$orig")/bin/clang; fi
for f in phasepaint media panorama mole; do
    "$cc" --target=x86_64-unknown-linux-musl -I"$d/musl" -isystem "${inputs[1]}/include" \
        -isystem "${inputs[4]}/include" -std=c11 -O2 -Wall -Wextra -Werror -fPIC \
        -ffunction-sections -fdata-sections -ffp-contract=off -fno-math-errno \
        -c "$f.c" -o "$d/$f.o"
done
ld.lld -static -pie --no-dynamic-linker -z relro -z now -s --gc-sections \
    -o "$root/bin/phasepaint-render" "$musl/rcrt1.o" "$musl/crti.o" \
    "$d/mole.o" "$d/phasepaint.o" "$d/panorama.o" "$d/media.o" "$d/musl/liblife.a" \
    "${inputs[3]}/lib/libz.a" "$musl/libc.a" "$musl/crtn.o"
