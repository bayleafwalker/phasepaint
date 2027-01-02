#!/bin/sh
set -eu
cd "$(dirname "$0")"
./build.sh
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
set -- 0 287 288 300 719 1000000000 18446744073709551615
for name in north-mole reed-light; do
  gzip -dc "../../experiments/living/lifeblood/programs/$name.qfp.gz" > "out/$name.lfb"
  PYTHONPATH=../../blood-native/transport python3 -B -c '
from pathlib import Path
import sys
from lfd import transform
p = Path(sys.argv[1])
p.with_suffix(".lfd").write_bytes(transform(p.read_bytes()))
' "out/$name.lfb"
  for ext in lfb lfd; do
    for sample in "$@"; do
      base=$work/$name.$ext.$sample
      out/mole "out/$name.$ext" "$sample" > "$base.rgba" 2> "$base.events"
    done
  done
done
"${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror check.c out/libphasepaint.a -lm -pthread -o out/check
out/check "$work/edited.lfb" < out/north-mole.lfb
out/check "$work/edited.lfd" < out/north-mole.lfd
node check.mjs "$work" "$@"
"${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror check-zoom.c out/libphasepaint.a -lm -pthread -o out/check-zoom
out/check-zoom < out/north-mole.lfb
out/check-zoom < out/north-mole.lfd
gzip -dc ../../blood-native/packs/demo.qfp.gz | out/check-zoom
gzip -dc ../../experiments/longform/demo.qfp.gz | out/check-zoom
node wide.mjs
"${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror check-deadlines.c out/libphasepaint.a -lm -pthread -o out/check-deadlines
(cd ../.. && node sdk/check-deadlines.mjs)
"${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror check-panorama.c out/libphasepaint.a -lm -pthread -o out/check-panorama
node check-panorama.mjs
"${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror check-projection.c out/libphasepaint.a -lm -pthread -o out/check-projection
out/check-projection
"${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror check-indexed.c out/libphasepaint.a -lm -pthread -o out/check-indexed
gzip -dc ../../blood-native/packs/demo.qfp.gz > "$work/demo.qfp"
gzip -dc ../../experiments/living/lifeblood/packs/north-mole.qfp.gz > "$work/mole.qfp"
out/check-indexed "$work/demo.qfp" 12
out/check-indexed "$work/mole.qfp" 144
if [ "$(uname -s)" = Linux ]; then
  # Keep the private Blood helper out of the shipped symbol table.
  objcopy --globalize-symbol=pn_mix out/libphasepaint.a "$work/test.a"
  "${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror check-mix.c "$work/test.a" -lm -pthread -o "$work/check-mix"
  "$work/check-mix"
  "${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror -DTRACE_HEAP check-gallery.c out/libphasepaint.a \
    -Wl,--wrap=malloc,--wrap=calloc,--wrap=realloc,--wrap=free -lm -pthread -o out/check-gallery
  out/check-gallery "$work/demo.qfp" out/north-mole.lfb
  out/check-gallery "$work/demo.qfp" out/north-mole.lfd
fi
if [ "$(uname -s)" = Linux ] && [ "${PP_DECODED_ONLY:-0}" != 1 ]; then
  private_libs=$(sed -n 's/^Libs.private: //p' out/phasepaint.pc)
  "${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror -DTRACE_HEAP check-load.c out/libphasepaint.a \
    -Wl,--wrap=malloc,--wrap=calloc,--wrap=realloc,--wrap=free $private_libs -o out/check-load
  node check-water.mjs "$work"
  out/check-load out/north-mole.lfd --water "$work/whole.pp" "$work/water.pp" "$work/stripped.pn" \
    "$work/whole.pn" "$work/whole.gz" "$work/water.gz" "$work/water-stream.gz" "$work/limit.gz" "$work/sparse.pn" "$work/dense.pn" "$work/scattered.pn" "$work/bands.pn" \
    ../../blood-native/packs/demo.qfp.gz \
    ../../experiments/living/lifeblood/programs/north-mole.qfp.gz \
    ../../experiments/living/lifeblood/packs/north-mole.qfp.gz out/north-mole.lfb \
    "$work/demo.qfp" "$work/mole.qfp" out/north-mole.lfd
fi
"${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror bench-pan.c out/libphasepaint.a -lm -pthread -o "$work/pan"
"$work/pan" < "$work/demo.qfp"
"$work/pan" < "$work/mole.qfp"
gzip -dc ../../experiments/longform/demo.qfp.gz | "$work/pan"
if [ "${PP_DECODED_ONLY:-0}" != 1 ]; then
  "${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror check-media.c -Lout -lphasepaint -Wl,-rpath,'$ORIGIN' -o out/check-media
  node check-media.mjs "$work"
  "${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror check-region.c -Lout -lphasepaint -Wl,-rpath,'$ORIGIN' -o out/check-region
  node --input-type=module -e 'import {packRegions} from "../panorama/regions.mjs"; import {painting} from "../panorama/painting.mjs"; process.stdout.write(await packRegions(painting()))' | out/check-region
  "${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror check-request.c -Lout -lphasepaint -Wl,-rpath,'$ORIGIN' -o out/check-request
  node check-request.mjs "$work"
  "${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror check-take.c -Lout -lphasepaint -Wl,-rpath,'$ORIGIN' -o out/check-take
  "${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror check-backup.c -Lout -lphasepaint -Wl,-rpath,'$ORIGIN' -o out/check-backup
  (cd ../.. && PP_BACKUP_CHECK=sdk/native/out/check-backup node sdk/check-gallery-archive.mjs)
  (cd ../.. && node sdk/check-take.mjs --stream && node --test sdk/take.test.mjs)
  python3 -B ../corpus/test-take-stream.py
  python3 -B -m unittest discover -s ../independent
  node check-independent.mjs "$work"
  node check-indexed.mjs "$work"
  node check-indexed-time.mjs "$work"
  node check-compact.mjs
  ./check-large.sh
  if [ "$(uname -s)" = Linux ]; then
    "${CC:-clang}" -std=c11 -O2 -Wall -Wextra -Werror check-pressure.c -Lout -lphasepaint -Wl,-rpath,'$ORIGIN' -o out/check-pressure
    out/check-pressure ../../blood-native/packs/demo.qfp.gz
    out/check-pressure ../../experiments/longform/demo.qfp.gz
    out/check-pressure ../../blood-native/packs/demo.qfp.gz --replace
    out/check-pressure ../../experiments/longform/demo.qfp.gz --replace
  fi
fi
