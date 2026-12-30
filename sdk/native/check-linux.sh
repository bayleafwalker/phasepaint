#!/usr/bin/env bash
# Run from the extracted client's directory via check-package.sh.
set -euo pipefail
prefix=$1
reader=$prefix/bin/phasepaint-render
lib=$prefix/lib/libphasepaint.so.1
mapfile -t inputs < "$PP_LINUX_INPUTS"
c=${inputs[6]}/lib
z=${inputs[7]}/lib
test -s "$prefix/share/licenses/phasepaint/musl.txt"
test -s "$prefix/share/licenses/phasepaint/zlib.txt"
readelf -lW "$reader" > headers
readelf -dW "$lib" > library
grep -Fq 'Library soname: [libphasepaint.so.1]' library
if grep -E 'NEEDED|RPATH|RUNPATH' dynamic || grep INTERP headers ||
    grep -E 'RPATH|RUNPATH' library ||
    grep -al '/nix/store/' "$reader" "$lib" "$prefix/lib/libphasepaint.a"; then
    echo "Unexpected dependency on a loader or build store" >&2
    exit 1
fi

# Assemble a conventional glibc client and a minimal guest root. Only
# individual runtime files get mounted. No host tree, cache or network.
"${CC:-clang}" -std=c11 -O2 -fPIE -I"$prefix/include/phasepaint" -c mole.c -o host.o
ld.lld -pie --dynamic-linker /lib64/ld-linux-x86-64.so.2 --disable-new-dtags -rpath /lib \
    -o host "$c/Scrt1.o" "$c/crti.o" host.o "$lib" "$c/libc.so.6" "$c/crtn.o"
jail=(bwrap --unshare-all --die-with-parent --clearenv --chdir /)
runtime=(--ro-bind "$c/ld-linux-x86-64.so.2" /lib64/ld-linux-x86-64.so.2
         --ro-bind "$c/libc.so.6" /lib/libc.so.6 --ro-bind "$c/libm.so.6" /lib/libm.so.6
         --ro-bind "$z/libz.so.1" /lib/libz.so.1 --ro-bind "$lib" /lib/libphasepaint.so.1)
for record in *.pr; do
    base=${record%.pr}
    files=(--ro-bind "$PWD/${base%-*}.pp" /scene --ro-bind "$PWD/$record" /request)
    for mode in standalone shared; do
        launch=(--ro-bind "$reader" /reader)
        if [[ $mode == shared ]]; then launch=(--ro-bind "$PWD/host" /reader "${runtime[@]}"); fi
        "${jail[@]}" "${launch[@]}" "${files[@]}" /reader /scene --request /request > actual 2> events || { cat events >&2; exit 1; }
        cmp "$base.rgba" actual
        cmp "$base.events" events
    done
done
# Control for unintended host-library access.
if "${jail[@]}" --ro-bind "$PWD/host" /reader "${files[@]}" /reader /scene --request /request > bad 2> error; then
    exit 1
fi
grep -q 'No such file or directory' error
echo '20 isolated replays matched. The dynamically linked control failed without its loader.'
for record in *.resume; do
    base=${record%.resume}
    "${jail[@]}" --ro-bind "$reader" /reader --ro-bind "$PWD/${base%-*}.pp" /scene \
        --ro-bind "$PWD/$record" /request /reader /scene --play /request 12 "${base##*-}" > actual 2> events
    cmp "$base.frames" actual
    cmp "$base.active" events
done
echo '120 continuous frames matched without network or host libraries.'
