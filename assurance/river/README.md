# Does a quiet join stay quiet at night?

> Counts on this page use the first-passage limit, which rejects the
> recording itself. [Corrected counts](LIMIT.md) are lower. To reproduce the
> ones here, add `--limit first` to audits and `--seam-limit first` to
> builds.

The [River hours](../../experiments/signals/FALLS.md) compiler balances each moving join against its strongest recorded contrast. Daylight changes the palette nonlinearly. Wet highlights survive even at night. A pair that passes at noon can exceed the camera reference after the same grade is applied to both pictures.

## Reproduce

Use the approved Tiny Water Fall-HD source from the [camera control](../../experiments/signals/README.md), the compiler dependencies, Pillow, Node 24 and a current Blood player. Run from the repository root.

```sh
export OPENBLAS_NUM_THREADS=1
player="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
dest="$(mktemp -d)/daylight"
python3 experiments/signals/falls.py "$source" "$dest" --player "$player" \
  --streams 5 --frames 49 --braid-samples 152 --balance-edges --margins 3 15 8 16 \
  --transport small --only-selected --save-maps --marks experiments/signals/waterfall.json
python3 assurance/river/daylight.py "$source" "$dest" --player "$player" --strict
PLAYER="$player" node studio/current/check.mjs "$dest/demo.qfp.gz" # set CHROME for this check
```

For the negative control, omit `--margins 3 15 8 16` and choose a new directory. Strict mode exits unsuccessfully after printing four witnesses. Each witness gives the largest signed difference between the output and reference RMS contrast, the two zero-based pose numbers and the daylight slot. The default comparison uses the current Blood Wasm ink function. Use `--module` to repeat with an archived driver.

## Method and results

Use the moving interfaces of the four original joins and their 47 aligned camera frames. Read one full period of each current from native Blood. Each boundary endpoint has a single owner, so pairwise comparisons can vary both clocks independently. For each of 1,024 grades, transform both the camera pixels and all output poses with the same Blood function. For each pair, sum squared RGB differences across all measured edges in that join. Compare against the largest corresponding camera sum at that grade. Matrix multiplication computes all pairs without storing a full image per combination. The checker recomputes each running worst case by direct subtraction.

| RMS margin per join (%) | Above reference out of 82,591,744 | Largest excess in RGB levels | Aligned RGB RMSE | Pack bytes |
| --- | ---: | ---: | ---: | ---: |
| 0, 0, 0, 0 | 81,951 | 1.928 | 7.219 | 888,263 |
| 3, 15, 5, 11 | 393 | 0.426 | 7.223 | 888,319 |
| 3, 15, 8, 16 | 0 | −0.030 | 7.224 | 888,313 |

The final revision costs 50 extra bytes in full and 22,364 bytes as an [update](../../blood-native/transport/REVISIONS.md) from the original public pack. All exterior pixels remained identical over 148 native poses. Direct native seeks confirmed the four noon maxima. The previous short-period test still recorded zero exact returns in 1,355 comparisons.

These are shot-specific settings. The margin lowers the compiler's target for each numbered boundary. An island that skips a current uses the strongest intervening margin. The solver is bounded and may miss its target, so check the output. The report covers aggregate contrast at measured moving edges in this locked-off shot with the original ownership. It cannot certify individual pixels, perceived seams, flash safety or edits made after compilation. The graded camera reference is a transformation of daytime footage, not a nighttime observation.

## Irregular ownership and enclosed currents

The [four-current waterfall](../../experiments/signals/FALLS.md#paint-enclosed-regions-and-disconnected-currents)
includes a detached stream and a join between currents 1 and 3. Checking
only consecutive clock IDs misses 163 measured edges. The verifier now
reads the compiler's saved maps, checks their hashes and source binding,
and reconstructs the camera window. It verifies every moving span against
the owner of **every pixel** in that span and checks the layer period,
clock step and offset. A changed map, an unexpected clock or a mismatch
between measured and reported interfaces stops the scan. Exports without
maps use the original automatic cut and default search length.

For each join the reference uses the same 47 aligned frames. Every
combination of both pose indices is included, even when two periods
share a factor. The checker requests the worst pair from Blood as one
independently driven frame with the other currents at their last poses.
The resulting boundary pixels must match the two one-clock measurements
before grading. The same driver grades the recorded and painted pixels.

| Currents | Edges | Pose pairs × 1,024 grades | Above before | Above after | Worst tuned RMS difference |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 and 2 | 97 | 19,329,024 | 607 | 0 | −0.246 |
| 1 and 3 | 163 | 18,788,352 | 11,747 | 0 | −0.226 |
| 2 and 3 | 196 | 20,354,048 | 5,295 | 0 | −0.329 |
| 3 and 4 | 184 | 19,642,368 | 0 | 0 | −0.496 |

The initial pack exceeded its reference 17,649 times out of 78,113,792.
At grade 624, poses 10 and 104 on currents 1 and 3 exceeded the reference
by 1.551 RGB levels. Margins of 2%, 10% and 0% brought all four joins
under the measured peaks. The skipped cut uses the larger of 2% and 10%.
The fourth current already passed, so its boundary retained the original
target. The smallest remaining gap was 0.226 RGB levels.

Aligned RGB RMSE went from 7.179 to 7.182. The full pack shrank from
900,893 to 900,854 bytes. The [revision patch](../../blood-native/transport/REVISIONS.md)
cost 16,257 bytes. Of the 925 distinct boundary pixels, 100 changed at
least once over 143 native samples, for 292 changed pixel samples. No
pixel outside that set of 925 changed. These are aggregate bounds on
the selected moving interfaces. A positive result does not guarantee
a pleasing image or rule out an individual high-contrast pixel.

### Reproduce the comparison

Use the source, dependencies and player from above. The default islands
build is an intentional negative control. It must exit with status 1 and
report daylight excesses before you rely on the tuned result.

```sh
runs=$(mktemp -d)
for version in islands islands-day; do
  set --
  if [ "$version" = islands-day ]; then set -- --margins 2 10 0; fi
  python3 experiments/signals/falls.py "$source" "$runs/$version" --player "$player" \
    --streams 4 --frames 49 --braid-samples 152 --only-selected \
    --anchors experiments/signals/waterfall-anchors.json \
    --marks experiments/signals/waterfall.json --balance-edges --transport small "$@"
done
python3 assurance/river/daylight.py "$source" "$runs/islands" --player "$player" --strict
```

Then run the strict tuned scan, exterior comparison and independent
small-array tests.

```sh
python3 assurance/river/daylight.py "$source" "$runs/islands-day" --player "$player" --strict
python3 assurance/river/check_daylight.py --source "$source" --player "$player" \
  --compare "$runs/islands" "$runs/islands-day"
python3 assurance/river/check_daylight.py
python3 blood-native/transport/revision.py make "$runs/islands/demo.qfp.gz" \
  "$runs/islands-day/demo.qfp.gz" "$runs/day.lfr"
```

[Measured pairs and witnesses](daylight-results.json) bind the two
island runs and three earlier five-current runs to their exact capture,
pack and daylight driver digests. The five-current runs reproduced
81,951, 393 and zero failures respectively. The scan records no footage.

## Find a single hard edge inside a passing join

Each camera edge has its own strongest RGB separation at each of 1,024
grades. Compare that peak with the highest possible separation of the two
independently held pixels at the same grade. Duplicate source colours
on either side can be collapsed because grading depends only on the ink
and light slot. Keep an actual pose on each side so the selected maximum
can be replayed. Each interface's strongest witness is drawn by native
Blood at the supplied phase vector and compared to the pose sweep.
The synthetic check compares the implementation with direct enumeration.

| Painting | Edges above their own peak at least once | Edge and grade combinations above peak | Largest increase in RGB levels |
| --- | ---: | ---: | ---: |
| Islands | 444 / 640 | 398,393 | 54.043 |
| Islands with daylight margins | 441 / 640 | 395,095 | 54.043 |
| Islands with individual edge repair | 144 / 640 | 98,689 | 23.135 |
| Sunlight | 320 / 430 | 291,754 | 58.458 |

The whole-border measure passed for both tuned layouts. At (128,91)
and (128,92) in tuned Islands, currents one and three held at poses 71
and 6 produce 83.403 levels of separation against 29.360 in camera
sample 42 at light slot 977. That pair can be examined even if the
timeline rarely places those poses together. A local increase is a
review target. A bright fleck of spray may be worth keeping.

```sh
out=$(mktemp -d)
python3 assurance/river/daylight.py "$source" "$runs/islands-day" \
  --player "$player" --individual --witness "$out/edges.json"
node experiments/signals/current-desk.mjs "$runs/islands-day" "$out/brush.html" "$out/edges.json"
node experiments/signals/check-witness.mjs "$runs/islands-day" "$out/edges.json"
```

Append `--strict` to exit unsuccessfully if any edge exceeds its own
peak. Without `--individual`, strict mode retains its whole-interface
meaning. The report contains positions and contrast values. The generated
desk embeds the painting. Keep both local for restricted inputs.

[Per-interface witnesses](individual-results.json) include a subsequent
repair using `--individual-edges` on top of the daylight margins. It
kept all 889 previously moving boundary pixels in motion. Boundary
motion RMS fell from 16.8635 to 15.6564. The largest remaining increase
is at (169,89) and (169,90), light 656. Inspect poses 2 and 1 of
currents one and three. The [comparison player](../../studio/current/#compare-two-revisions-at-the-same-instant)
can also show the old and new paintings together.

## How long does a bright edge last?

Add `--dwell` to the individual audit above. It follows the paged
viewer's first 1,440 samples at 12 Hz with a two-minute day, variation
100, seed 71 and no holds. Each sample uses the Blood driver at the
first integer millisecond of its tick. At each edge the reference is
the largest separation of that same pair of neighbouring pixels in
the camera window under the same light. Runs stop at the record ends.

| [Edition](dwell-results.json) | Edges ever above | Edge samples above | More than five RGB RMS levels above | Sum of positive excess |
| --- | ---: | ---: | ---: | ---: |
| Daylight margins | 405 | 15,143 | 6,493 | 81,821 |
| Individual repair | 134 | 16,896 | 4,463 | 62,145 |

The repair reduces severe excursions while spreading small ones over
more samples. On the fourth interface, one run at (153,125) lasts 128
ticks, starting at tick 115. The earlier edition's longest run on that
interface was six ticks. Both editions exceed the local peak throughout
the record at (2,105) and (2,106). Five levels is a diagnostic cut chosen
for this comparison. Visibility and preference still need viewer review.
The record covers one driver setting and does not measure presentation
jitter or prove behaviour on other days.

See the [connected outline audit](OUTLINES.md) for spatial clusters,
moving seams and a generated crossing control.
