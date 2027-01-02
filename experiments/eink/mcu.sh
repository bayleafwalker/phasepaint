#!/bin/sh
# mcu.sh IRDIR OUTDIR: compile Blood's wasm32 LLVM IR for microcontrollers.
# Called by "build.sh OUT mcu". Rewritten: the module triple, the data layout,
# the wasm feature attributes and the allocator's two wasm memory instructions
# (to "no memory"; the core allocates nothing). Pointers stay 32 bits.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
pkg() { nix build --inputs-from "$root" "nixpkgs#$1" --no-link --print-out-paths | grep -v -e '-man$' -e '-dev$' -e '-lib$' -e '-info$' | head -1; }
clang=${CLANG_MCU:-$(pkg llvmPackages.clang-unwrapped)/bin/clang}
llvm=$(pkg llvmPackages.bintools-unwrapped)/bin
out=$2
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
for cpu in cortex-m0plus cortex-m4 esp32-c3; do
    case $cpu in
        cortex-m0plus) triple=thumbv6m-none-eabi flags="-mcpu=$cpu" layout='e-m:e-p:32:32-Fi8-i64:64-v128:64:128-a:0:32-n32-S64' ;;
        cortex-m4) triple=thumbv7em-none-eabi flags="-mcpu=$cpu" layout='e-m:e-p:32:32-Fi8-i64:64-v128:64:128-a:0:32-n32-S64' ;;
        esp32-c3) triple=riscv32-none-elf flags='-march=rv32imc -mabi=ilp32' layout='e-m:e-p:32:32-i64:64-n32-S128' ;;
    esac
    mkdir -p "$tmp/$cpu"
    for ll in "$1"/*.ll; do
        sed -e "s/^target datalayout = .*/target datalayout = \"$layout\"/" -e "s/^target triple = .*/target triple = \"$triple\"/" \
            -e 's/\(tail \)\{0,1\}call i32 @llvm\.wasm\.memory\.size\.i32([^)]*)/add i32 0, 0/' \
            -e 's/\(tail \)\{0,1\}call i32 @llvm\.wasm\.memory\.grow\.i32([^)]*)/add i32 0, -1/' \
            -e 's/ thread_local\(([a-z]*)\)\{0,1\} / /' \
            -e 's/call \(align [0-9]* \)\{0,1\}ptr @llvm\.threadlocal\.address\.p0(ptr \(align [0-9]* \)\{0,1\}\([^)]*\))/getelementptr i8, ptr \3, i32 0/' \
            -e 's/ *"target-\(cpu\|features\|abi\)"="[^"]*"//g' "$ll" > "$tmp/$cpu/$(basename "$ll")"
    done
    # Link Blood's modules and drop what the exports cannot reach, then compile.
    "$llvm/llvm-link" -o "$tmp/$cpu.bc" "$tmp/$cpu"/*.ll
    "$llvm/opt" -passes='internalize,globaldce' -internalize-public-api-list=pp_bytes,pp_open,pp_update,pp_row \
        -o "$tmp/$cpu.used.bc" "$tmp/$cpu.bc"
    mkdir -p "$out/$cpu"
    "$clang" --target=$triple $flags -Oz -ffreestanding -ffunction-sections -fdata-sections -fstack-usage \
        -Wno-override-module -c "$tmp/$cpu.used.bc" -o "$out/$cpu/eink.o"
    "$llvm/llvm-size" "$out/$cpu/eink.o" | tail -1 | awk -v c=$cpu '{print c " object: text " $1 " data " $2 " bss " $3}'
    # Link with only what the four exports reach, with the compiler's own
    # division and shift helpers where an embedded toolchain provides them.
    case $cpu in
        esp32-c3) helpers= ;;
        *) arm=${ARM_GCC:-$(pkg gcc-arm-embedded)/bin/arm-none-eabi-gcc}; helpers=$("$arm" -mcpu=$cpu -mthumb -print-libgcc-file-name) ;;
    esac
    if [ -n "$helpers" ]; then
        "$llvm/ld.lld" --gc-sections -e pp_update -u pp_open -u pp_row -u pp_bytes --defsym=__heap_base=0 \
            "$out/$cpu/eink.o" "$helpers" -o "$out/$cpu/eink.elf"
        "$llvm/llvm-size" "$out/$cpu/eink.elf" | tail -1 | awk -v c=$cpu '{print c " linked: text " $1 " data " $2 " bss " $3}'
    fi
    "$llvm/llvm-nm" -u "$out/$cpu/eink.o" | awk -v c=$cpu '{printf "%s%s", (NR==1 ? c " needs:" : ""), " " $NF} END {print ""}'
done
