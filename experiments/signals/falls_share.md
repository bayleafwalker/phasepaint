# Keep a moving structure on one path

> Counts on this page use the first-passage limit, which rejects the
> recording itself. [Corrected counts](../../assurance/river/LIMIT.md) are lower. To reproduce the
> ones here, add `--limit first` to audits and `--seam-limit first` to
> builds.

When a painted boundary cuts a continuous shape, let both sides
sample the same captured passage. `--share-paths` assigns multiple
painted regions to one physical Blood clock. `--fit-shared` fits the
colours that meet at the original boundary at each shared pose.
Both options work offline. No player changes or new file format are
needed.

## Edit the assignment

Keep the original ownership map or anchor strokes. Copy the
[waterfall assignment](share-waterfall.json) and edit its one-based
region numbers.

```json
{"version":1,"paths":[1,2,3,3]}
```

Regions three and four now use region three's primary passage, both
additional passages, wrap and driver. They pool their original ink
budgets. A hold, scrub or variation setting on the third clock affects
both. To regain four independent clocks, use `[1,2,3,4]` or omit both
flags. A path must point directly to a self-assigned region. Region one
keeps its own path so the common comparison window stays intact.
This edition supports whole-region assignments on braided clips with
two to five authored regions. Paint a narrower ownership region if
only a narrow strip should follow a neighbour.

The output keeps editable maps and a normalized `paths.json`. To revise
it, copy that JSON and pass the revised file explicitly to the next
build. `--maps` alone reads the painted maps. The original source
window and all route choices remain in `report.json`. Its `primary`
entries identify authored regions, `periods` and `passages` identify
physical clocks, and `sharedPaths.regionClocks` maps between them.
A changed number of clocks needs a separate player bundle. The
side-by-side comparison player requires identical schedules.

## Reproduce

Use the [compiler environment](FALLS.md#build-and-play) with Pillow,
Node, the Blood player and current.wasm. The first example uses
the [generated crossing](../../assurance/river/OUTLINES.md). Run from
the repository root. Set `PLAYER` to the native player.

```sh
export OPENBLAS_NUM_THREADS=1
threads=$(mktemp -d)/crossing
python3 assurance/river/crossing.py "$threads"
python3 experiments/signals/falls.py "$threads/crossing.mkv" "$threads/bridge" \
  --player "$PLAYER" --maps "$threads" --streams 2 --frames 32 --braid-samples 100 \
  --only-selected --balance-edges --individual-edges --edge-dwell --transport small \
  --share-paths experiments/signals/share-crossing.json --fit-shared
PP_PACK_DIR="$threads/bridge" "$PLAYER" demo
```

For the authorized local waterfall clip, keep the same settings as
[Drift](falls_dwell.md) and add the assignment.

```sh
bridge=$(mktemp -d)/islands-bridge
python3 experiments/signals/falls.py "$source" "$bridge" --player "$PLAYER" \
  --streams 4 --frames 49 --braid-samples 152 --only-selected \
  --anchors experiments/signals/waterfall-anchors.json \
  --marks experiments/signals/waterfall.json --balance-edges --margins 2 10 0 \
  --transport small --individual-edges --edge-dwell \
  --share-paths experiments/signals/share-waterfall.json --fit-shared
```

For either clip, build a second output at `join` with the same
assignment and omit only `--fit-shared`. Set `source`, `drift`,
`join` and `bridge` to the clip and its three edition paths.

```sh
python3 assurance/river/check_paths.py
python3 assurance/river/daylight.py "$source" "$bridge" --player "$PLAYER" --strict
python3 assurance/river/daylight.py "$source" "$bridge" --player "$PLAYER" --individual --dwell
python3 assurance/river/outline.py "$source" "$drift" "$join" "$bridge"
python3 assurance/river/check_daylight.py --source "$source" --compare "$join" "$bridge"
python3 experiments/signals/falls_dwell_check.py "$source" "$join" "$bridge"
```

## Results and limitations

[Native measurements](../../assurance/river/path-results.json) cover
1,440 frames at 12 Hz through a two-minute day, seed 71 and variation
100. A [joined sample](../../assurance/river/OUTLINES.md) is one side
above its strongest reference contrast and touching another such side
on that frame. Severe samples exceed the reference by over five levels.
Errors are RGB RMS over the aligned source prefix.

| Clip and edition | Joined samples | Severe joined | Longest joined track | RGB error | Pack bytes |
|---|---:|---:|---:|---:|---:|
| Crossing, independent Drift | 34,834 | 5,515 | 54 | 6.644 | 378,649 |
| Crossing, shared Join | 19,962 | 5,503 | 10 | 4.256 | 348,345 |
| Crossing, fitted Bridge | 1,100 | 10 | 3 | 4.271 | 371,739 |
| Waterfall, independent Drift | 317 | 66 | 2 | 7.259 | 909,915 |
| Waterfall, shared Join | 1,893 | 702 | 2 | 6.522 | 1,044,761 |
| Waterfall, fitted Bridge | 197 | 0 | 2 | 6.525 | 1,050,806 |

**Sharing alone made the waterfall seam worse.** Join failed 2,578
aggregate pose/light checks on the waterfall and 32,790 on the
crossing. A lighter fit with a 93% instantaneous contrast target and
weight two still failed 401 waterfall checks. The final fit targets
82% with weight six. Both fitted packs passed the aggregate audit,
covering 58,613,760 waterfall and 84,992 crossing combinations. This
is a tuned result on one shot and one generated stress control.
The same solver may miss the aggregate target on new material.

The audit still checks **every original moving boundary**, even
when it vanishes from the physical ownership cut. It checks the full
pose product for separate clocks and only equal poses when one
physical clock runs both regions. Independently posing the two halves
of a linked pair would count impossible frames. The stricter local
test still flags 146 of 640 waterfall sides, up from Drift's 130,
and 156 of 201 crossing sides. Zero severe joined samples on the
waterfall still leaves 211 individual severe samples in this playback.

The waterfall's nominal unvaried cycle fell from 5,486,052 to 238,524
ticks. The crossing went from 6,806 to 83, under seven seconds at
12 Hz. Regrouping changed the waterfall's moving support by losing
one pixel and gaining two. The subsequent fit kept every moving
pixel in both linked packs, 17,326 and 25,500 respectively. Waterfall
motion RMS changed from 18.078 in Drift to 18.622 in Bridge.
Crossing motion fell from 14.090 to 13.232. No preference or perceived
smoothness was measured.

Paged first transfers for Bridge were 127,529 and 89,006 bytes
respectively. Fetching every crossing group costs 545,240 bytes,
substantially more than its single compressed pack. The verified
Join-to-Bridge patches were 133,228 and 61,136 bytes. In the results
file, `excessByProfile` records total and severe side samples for each
seed/variation pair, including two additional playback controls.

## How the fit works

The compiler balances independent clocks first. For linked contacts
it solves the ink choices jointly over a forest of touching pixels
for each pose. A pair's penalty accounts for positive excess over
all 1,024 grades, contrast in the actual captured pose and colour
distortion. The candidate palette is the group's existing inks and
each pixel's ground colour. Source grading runs in bounded batches.

Static pixels, held pixels, cycle endpoints and contacts with another
clock remain fixed. A failed movement check locks that pixel and
repeats the solve, falling back to the original assignment after
bounded retries. Against the unfitted shared trace each pixel retains
55–120% cyclic motion RMS, at least 80% of changes and cosine
similarity of at least 0.55. A different assignment changes which
poses exist, so the two motion traces across that edit are compared
by support and aligned measurements instead.

[Localized contact paths](falls_contact.md) keep each original clock running and link only a chosen strip of pixels.
