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
arch=${PP_LINUX_ARCH:-x86_64}
cc=${CLANG:-clang}
orig=$(dirname "$(command -v "$cc")")/../nix-support/orig-cc
if [[ -f $orig ]]; then cc=$(cat "$orig")/bin/clang; fi
builtins=()
if [[ $arch == aarch64 ]]; then
    [[ ${#inputs[@]} == 11 ]] || { echo "Expected ARM64 inputs" >&2; exit 2; }
    builtins=("${inputs[10]}/lib/linux/libclang_rt.builtins-aarch64.a")
    install -m 644 LLVM-LICENSE.txt "$root/share/licenses/phasepaint/"
    ../blood/assemble.sh "$d/gnu" native
    (cd "$d/gnu"
     HOME="$d" XDG_CACHE_HOME="$d/cache" blood build life --target aarch64-unknown-linux-gnu \
        --release --emit staticlib --emit-header abi.h -o liblife.a)
    ../blood/assemble.sh "$d/gnu-media" media
    (cd "$d/gnu-media"
     HOME="$d" XDG_CACHE_HOME="$d/cache" blood build media --target aarch64-unknown-linux-gnu \
        --release --emit staticlib -o libmedia.a)
    sed -i '/^extern [^(]*[ *]pp[ik]\?_[a-z_]*(/d' "$d/gnu/abi.h"
    for f in panorama; do
        "$cc" --target=aarch64-unknown-linux-gnu -I"$d/gnu" -isystem "${inputs[8]}/include" \
            -isystem "${inputs[9]}/include" -std=c11 -O2 -Wall -Wextra -Werror -fPIC \
            -ffp-contract=off -fno-math-errno -c "$f.c" -o "$d/gnu/$f.o"
    done
    (
        cd "$d/gnu"
        ld.lld -r -o combined.o panorama.o --whole-archive liblife.a --no-whole-archive
        "${LLVM_OBJCOPY:-llvm-objcopy}" --wildcard --keep-global-symbol='pp_*' --keep-global-symbol='ppm_*' \
            combined.o kernel.o
        ld.lld -r --force-group-allocation -o media-all.o --whole-archive ../gnu-media/libmedia.a --no-whole-archive
        "${LLVM_OBJCOPY:-llvm-objcopy}" --wildcard --keep-global-symbol='pp_*' media-all.o media.o
        ar rcsD "$root/lib/libphasepaint.a" kernel.o media.o
    )
else
    [[ ${#inputs[@]} == 8 ]] || { echo "Expected x86-64 inputs" >&2; exit 2; }
fi
musl=${inputs[0]}/lib
libc=${inputs[6]}/lib
notices=$root/share/licenses/phasepaint
tar -xOzf "${inputs[2]}" --wildcards 'musl-*/COPYRIGHT' > "$notices/musl.txt"
tar -xOzf "${inputs[5]}" --wildcards --no-wildcards-match-slash 'zlib-*/LICENSE' > "$notices/zlib.txt"

# Blood can emit dynamic TLS access on x86-64. The resolver is in
# the glibc loader. Keep -z defs and record its SONAME only when used.
loader=ld-linux-x86-64.so.2
if [[ $arch == aarch64 ]]; then loader=ld-linux-aarch64.so.1; fi
# Keep the C SDK on the glibc ABI. Resolve only by SONAME at run time.
echo 'PHASEPAINT_1 { global: pp_*; local: *; };' > "$d/exports.map"
ld.lld -shared --gc-sections -z defs --version-script="$d/exports.map" --soname=libphasepaint.so.1 \
    -o "$root/lib/libphasepaint.so.1" --whole-archive "$root/lib/libphasepaint.a" \
    --no-whole-archive "$libc/libc_nonshared.a" "$libc/libc.so.6" "$libc/libm.so.6" \
    "${inputs[7]}/lib/libz.so.1" --as-needed "$libc/$loader"

# Build the CLI separately. Blood and its host must agree on the libc ABI.
../blood/assemble.sh "$d/musl" native
(cd "$d/musl"
 HOME="$d" XDG_CACHE_HOME="$d/cache" blood build life --target "${arch}-unknown-linux-musl" \
    --release --emit staticlib --emit-header abi.h -o liblife.a)
sed -i '/^extern [^(]*[ *]pp[ik]\?_[a-z_]*(/d' "$d/musl/abi.h"
../blood/assemble.sh "$d/musl-media" media
(cd "$d/musl-media"
 HOME="$d" XDG_CACHE_HOME="$d/cache" blood build media --target "${arch}-unknown-linux-musl" \
    --release --emit staticlib -o libmedia.a)
# Both libraries carry the Blood runtime: keep only the API of this one.
ld.lld -r --force-group-allocation -o "$d/musl-media/combined.o" --whole-archive "$d/musl-media/libmedia.a" --no-whole-archive
"${LLVM_OBJCOPY:-llvm-objcopy}" --wildcard --keep-global-symbol='pp_*' "$d/musl-media/combined.o" "$d/media.o"
for f in panorama mole; do
    "$cc" --target="${arch}-unknown-linux-musl" -I"$d/musl" -isystem "${inputs[1]}/include" \
        -isystem "${inputs[4]}/include" -std=c11 -O2 -Wall -Wextra -Werror -fPIC \
        -ffunction-sections -fdata-sections -ffp-contract=off -fno-math-errno \
        -c "$f.c" -o "$d/$f.o"
done
ld.lld -static -pie --no-dynamic-linker -z relro -z now -s --gc-sections \
    -o "$root/bin/phasepaint-render" "$musl/rcrt1.o" "$musl/crti.o" \
    "$d/mole.o" "$d/panorama.o" "$d/media.o" "$d/musl/liblife.a" \
    "${inputs[3]}/lib/libz.a" "$musl/libc.a" "${builtins[@]}" "$musl/crtn.o"
