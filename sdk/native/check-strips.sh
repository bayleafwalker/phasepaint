#!/usr/bin/env bash
# Run in a temporary directory with packaged x86 and emulated ARM checkers.
set -euo pipefail
cat > split.pn <<'PN'
PN01["Split",3440,1440,24,[["move",80],["tide",137]],[[1193046,15722088,0,1440,255,-1,0],[14676104,15765788,0,1440,198,-1,0]],[[-1,0,[0,0],[[0,0,0,0,3440,1440]]],[0,0,[-50,0,80,40],[[1,0,20,20,120,680],[1,1,3300,70,3439,700]]]],[720,1,25,10],[[-1,0,[0,0],[[1,0,0,0,3440,1440],[1,0,0,0,3440,1440]]]]]
PN
# The wire ends at the closing bracket.
truncate -s -1 split.pn
for t in 0 1 40 79 18446744073709551615 0; do
    echo "$t 0 0 3440 1440 513 217 0"
done > split.views
sed 's/\[0,0,0,0,3440,1440\]/[0,0,-50,0,3490,1440]/' split.pn >wide.pn
if [[ ${1:-} == --fixtures ]]; then exit 0; fi
# Add a self-intersection and a concave shelf under the two washes.
sed 's/\[1,0,20,20,120,680\]/[1,2,20,20,120,680,20,680,120,20],[1,2,3,7,90,7,90,240,40,240,40,600,3,600]/' split.pn >crossings.pn
test -s crossings.pn
if cmp -s split.pn crossings.pn; then exit 1; fi
for media in split.pn wide.pn crossings.pn; do
    ./split-x86 "$media" < split.views > split.ref
    qemu-aarch64 ./split-arm "$media" < split.views > split.actual
    cmp split.ref split.actual
done
echo 'Both packaged readers matched eighteen separated-motion views and exact retained damage'
