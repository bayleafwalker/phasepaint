#!/usr/bin/env bash
# Called by check-package.sh in a directory of Wasm-authored PR01 requests.
set -euo pipefail
arm=$1
src=$(realpath "$(dirname "$0")")
mapfile -t inputs < "$PP_LINUX_INPUTS"
c=${inputs[6]}/lib
z=${inputs[7]}/lib
cc=${CLANG:-clang}
orig=$(dirname "$(command -v "$cc")")/../nix-support/orig-cc
if [[ -f $orig ]]; then cc=$(cat "$orig")/bin/clang; fi
if [[ -z ${PP_X86_ARCHIVE:-} ]]; then
    PP_X86_ARCHIVE=$PWD/x86.tar.gz
    PP_LINUX_ARCH=x86_64 PP_LINUX_INPUTS= "$src/package.sh" "$PP_X86_ARCHIVE"
fi
mkdir x86
tar xzf "$PP_X86_ARCHIVE" -C x86
diff -r x86/include "$arm/include"
cmp x86/lib/pkgconfig/phasepaint.pc "$arm/lib/pkgconfig/phasepaint.pc"
test -s "$arm/share/licenses/phasepaint/LLVM-LICENSE.txt"
for pkg in x86 "$arm"; do
    machine=AArch64
    if [[ $pkg == x86 ]]; then machine='Advanced Micro Devices X86-64'; fi
    reader=$pkg/bin/phasepaint-render
    readelf -h "$reader" "$pkg/lib/libphasepaint.so" "$pkg/lib/libphasepaint.a" > header
    awk -v arch="$machine" '/Machine:/{if (!index($0,arch)) exit 1; count++} END{if(count<4)exit 1}' header
    readelf -lW "$reader" > segments
    readelf -dW "$reader" > dynamic
    readelf -dW "$pkg/lib/libphasepaint.so" > library
    grep -Fq 'Library soname: [libphasepaint.so.1]' library
    if grep INTERP segments || grep NEEDED dynamic || grep -E 'RPATH|RUNPATH' library ||
        grep -al '/nix/store/' "$reader" "$pkg/lib/libphasepaint.so" "$pkg/lib/libphasepaint.a"; then
        exit 1
    fi
    nm -D --defined-only "$pkg/lib/libphasepaint.so" | awk '$3~/^pp_/ {print $3}' | sort > symbols
    if [[ $pkg == x86 ]]; then cp symbols reference; else cmp symbols reference; fi
done

node "$src/check-blends.mjs" x86/bin/phasepaint-render
node "$src/check-blends.mjs" qemu-aarch64 "$arm/bin/phasepaint-render"

# Build a consumer against the extracted headers only. Check both library
# forms with the same PR01 bytes, event names and wake deltas as Wasm.
for probe in request take; do
    cp "$src/check-$probe.c" .
    "$cc" --target=aarch64-unknown-linux-gnu -I"$arm/include/phasepaint" -isystem "${inputs[8]}/include" \
        -std=c11 -O2 -Wall -Wextra -Werror -fPIE -c "check-$probe.c" -o "$probe.o"
    for kind in so a; do
        ld.lld -pie --dynamic-linker "$c/ld-linux-aarch64.so.1" --disable-new-dtags \
            -rpath "$arm/lib:$c:$z" -o "$probe.$kind" "$c/Scrt1.o" "$c/crti.o" "$probe.o" \
            "$arm/lib/libphasepaint.$kind" "$c/libc_nonshared.a" "$c/libc.so.6" "$c/libm.so.6" \
            "$z/libz.so.1" "$c/crtn.o"
    done
done
# The same out-of-order seeks exercise the standalone packaged reader and
# both installed library forms. Keep the probes outside the install tree.
mkdir timed
ln -s "$arm/bin/phasepaint-render" timed/mole.arm
printf '#!/bin/sh\nexec qemu-aarch64 "$0.arm" "$@"\n' > timed/mole
cat > timed/check-take <<'EOF'
#!/bin/sh
set -eu
cd "$(dirname "$0")"
qemu-aarch64 ../take.a "$@" > static
qemu-aarch64 ../take.so "$@" > shared
cmp static shared
cat shared
EOF
chmod +x timed/mole timed/check-take
(export PLAYER="$PWD/timed/mole"; cd "$src/../.."; node sdk/check-take.mjs --stream)
echo 'Packaged ARM64 timed requests, retained streams and both wake probes matched under QEMU'
# Retained strips must reproduce full draws and exact 8 x 8 flags on
# both packaged architectures. Compile against the installed headers.
cp "$src/check-panorama.c" .
"${CLANG:-clang}" -std=c11 -O2 -Wall -Wextra -Werror -Ix86/include/phasepaint \
    check-panorama.c x86/lib/libphasepaint.a -lm -pthread -o split-x86
"$cc" --target=aarch64-unknown-linux-gnu -I"$arm/include/phasepaint" -isystem "${inputs[8]}/include" \
    -std=c11 -O2 -Wall -Wextra -Werror -fPIE -c check-panorama.c -o split.o
ld.lld -pie --dynamic-linker "$c/ld-linux-aarch64.so.1" --disable-new-dtags \
    -rpath "$arm/lib:$c:$z" -o split-arm "$c/Scrt1.o" "$c/crti.o" split.o \
    "$arm/lib/libphasepaint.so" "$c/libc_nonshared.a" "$c/libc.so.6" "$c/libm.so.6" \
    "$z/libz.so.1" "$c/crtn.o"
cp "$src/check-projection.c" .
"$cc" --target=aarch64-unknown-linux-gnu -I"$arm/include/phasepaint" -isystem "${inputs[8]}/include" \
    -std=c11 -O2 -Wall -Wextra -Werror -fPIE -c check-projection.c -o projection.o
ld.lld -pie --dynamic-linker "$c/ld-linux-aarch64.so.1" --disable-new-dtags \
    -rpath "$arm/lib:$c:$z" -o projection-arm "$c/Scrt1.o" "$c/crti.o" projection.o \
    "$arm/lib/libphasepaint.so" "$c/libc_nonshared.a" "$c/libc.so.6" "$c/libm.so.6" \
    "$z/libz.so.1" "$c/crtn.o"
qemu-aarch64 ./projection-arm
bash "$src/check-strips.sh"
# Verify a mixed gallery against both installed SDKs with no host heap hooks.
cp "$src/check-gallery.c" .
gzip -dc "$src/../../blood-native/packs/demo.qfp.gz" > gallery.qfp
"${CLANG:-clang}" -std=c11 -O2 -Wall -Wextra -Werror -Ix86/include/phasepaint \
    check-gallery.c x86/lib/libphasepaint.a -lm -pthread -o gallery-x86
"$cc" --target=aarch64-unknown-linux-gnu -I"$arm/include/phasepaint" -isystem "${inputs[8]}/include" \
    -std=c11 -O2 -Wall -Wextra -Werror -fPIE -c check-gallery.c -o gallery.o
ld.lld -pie --dynamic-linker "$c/ld-linux-aarch64.so.1" --disable-new-dtags \
    -rpath "$arm/lib:$c:$z" -o gallery-arm "$c/Scrt1.o" "$c/crti.o" gallery.o \
    "$arm/lib/libphasepaint.so" "$c/libc_nonshared.a" "$c/libc.so.6" "$c/libm.so.6" \
    "$z/libz.so.1" "$c/crtn.o"
./gallery-x86 gallery.qfp sample.lfd > gallery.expected
qemu-aarch64 ./gallery-arm gallery.qfp sample.lfd > gallery.actual
cmp gallery.expected gallery.actual
cat gallery.actual
cp "$src/check-load.c" .
node "$src/check-water.mjs" .
# Inflater allocations contribute to the measured peak. Compare like
# versions from the two pinned Linux sets, including for external archives.
if [[ -z ${PP_X86_INPUTS:-} ]]; then
    PP_LINUX_ARCH=x86_64 "$src/linux-inputs.sh" > x86-inputs
    PP_X86_INPUTS=$PWD/x86-inputs
fi
mapfile -t host_inputs < "$PP_X86_INPUTS"
[[ ${host_inputs[5]} == "${inputs[5]}" ]] || { echo "Different zlib sources" >&2; exit 1; }
host_z=${host_inputs[7]}/lib
"${CLANG:-clang}" -std=c11 -O2 -Wall -Wextra -Werror -Ix86/include/phasepaint \
    check-load.c x86/lib/libphasepaint.a -lm -pthread -L"$host_z" -Wl,-rpath,"$host_z" -lz -o load-x86
"$cc" --target=aarch64-unknown-linux-gnu -I"$arm/include/phasepaint" -isystem "${inputs[8]}/include" \
    -std=c11 -O2 -Wall -Wextra -Werror -fPIE -c check-load.c -o load.o
ld.lld -pie --dynamic-linker "$c/ld-linux-aarch64.so.1" --disable-new-dtags \
    -rpath "$arm/lib:$c:$z" -o load-arm "$c/Scrt1.o" "$c/crti.o" load.o \
    "$arm/lib/libphasepaint.so" "$c/libc_nonshared.a" "$c/libc.so.6" "$c/libm.so.6" \
    "$z/libz.so.1" "$c/crtn.o"
./load-x86 sample.lfd qfp1.pp qfp2.pp lfb.pp lfd.pp --water whole.pp water.pp stripped.pn water.gz water-stream.gz sparse.pn dense.pn scattered.pn bands.pn > load.expected
qemu-aarch64 ./load-arm sample.lfd qfp1.pp qfp2.pp lfb.pp lfd.pp --water whole.pp water.pp stripped.pn water.gz water-stream.gz sparse.pn dense.pn scattered.pn bands.pn > load.actual
diff -u load.expected load.actual
cat load.actual
# Exercise a persistent renderer so the previous grid can supply warm keys.
cp "$src/bench-pan.c" .
"$cc" --target=aarch64-unknown-linux-gnu -I"$arm/include/phasepaint" -isystem "${inputs[8]}/include" \
    -std=c11 -O2 -Wall -Wextra -Werror -fPIE -c bench-pan.c -o pan.o
ld.lld -pie --dynamic-linker "$c/ld-linux-aarch64.so.1" --disable-new-dtags \
    -rpath "$arm/lib:$c:$z" -o pan "$c/Scrt1.o" "$c/crti.o" pan.o \
    "$arm/lib/libphasepaint.so" "$c/libc_nonshared.a" "$c/libc.so.6" "$c/libm.so.6" \
    "$z/libz.so.1" "$c/crtn.o"
gzip -dc "$src/../../experiments/longform/demo.qfp.gz" | qemu-aarch64 ./pan > /dev/null
echo 'ARM64 compact and full indexes matched 672 moving and stationary views under emulation'
bash "$src/check-play.sh" qemu-aarch64 "$arm/bin/phasepaint-render"
count=0
for record in *.pr; do
    base=${record%.pr}
    scene=${base%-*}.pp
    x86/bin/phasepaint-render "$scene" --request "$record" > ref 2> names
    cmp "$base.rgba" ref
    cmp "$base.events" names
    qemu-aarch64 "$arm/bin/phasepaint-render" "$scene" --request "$record" > actual 2> events
    cmp ref actual
    cmp names events
    cat "$record" ref > expected
    for kind in so a; do
        qemu-aarch64 "./request.$kind" "$scene" "$record" > actual 2> schedule
        cmp expected actual
        cmp "$base.schedule" schedule
    done
    ((++count))
done
[[ $count == 10 ]]
status=0
qemu-aarch64 "$arm/bin/phasepaint-render" pn.pp --request lfb-288.pr > bad 2> error || status=$?
[[ $status == 2 && ! -s bad ]]
grep -q 'mismatched edition' error
echo "Both standalone readers and both ARM64 SDK links matched $count saved requests"
# Run the complete browser qualification sequence against both
# installed readers, including the reflection and single-pixel views.
# This writes extra PR01 files, so run after the fixed ten-record loop.
(
    client=$PWD
    cd "$src/../.."
    node --input-type=module - "$client" "$arm/bin/phasepaint-render" <<'JS'
import {portableCheck} from './sdk/portable-check.mjs'
const [client,arm]=process.argv.slice(2)
await portableCheck(client,client+'/x86/bin/phasepaint-render',arm)
console.log('Packaged ARM64 and x86 readers matched the offline kit and Python decoder')
JS
)
if [[ -n ${PP_GUEST_KERNEL:-} ]]; then "$src/check-guest.sh" "$arm/bin/phasepaint-render"; fi
