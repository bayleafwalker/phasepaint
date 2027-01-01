# Reduce isolated peaks along a moving join

> Counts on this page use the first-passage limit, which rejects the
> recording itself. [Corrected counts](../../assurance/river/LIMIT.md) are lower. To reproduce the
> ones here, add `--limit first` to audits and `--seam-limit first` to
> builds.

The [aggregate daylight check](../../assurance/river/) sums contrast
across a whole join. One pixel pair can still become brighter against
its neighbour than it ever did in the recorded shot. The optional
`--individual-edges` pass changes the local palette choices at measured
moving boundaries. It needs Node and the existing Blood current.wasm
at compile time. Playback and the file format stay unchanged.

## Compile and verify

Use the source, compiler environment and native player in
[the island recipe](FALLS.md#paint-enclosed-regions-and-disconnected-currents).
Set `base` to the four-current build made with margins 2, 10, 0.
Compile a new edition with the same margins.

```sh
export OPENBLAS_NUM_THREADS=1
out=$(mktemp -d)/islands-shoulder
python3 experiments/signals/falls.py "$source" "$out" --player "$player" \
  --streams 4 --frames 49 --braid-samples 152 --only-selected \
  --anchors experiments/signals/waterfall-anchors.json \
  --marks experiments/signals/waterfall.json --balance-edges --margins 2 10 0 \
  --transport small --individual-edges
python3 assurance/river/daylight.py "$source" "$out" --player "$player" --strict
python3 assurance/river/daylight.py "$source" "$out" --player "$player" --individual
python3 assurance/river/check_daylight.py --source "$source" --player "$player" --compare "$base" "$out"
python3 experiments/signals/falls_edges_test.py --player "$player" --compare "$base" "$out"
```

Omit `--individual-edges` when building the baseline. Adding `--strict`
to the individual scan still fails on this material. The residual
witnesses are real. Use the independent checks after every recompile.

## What changed on the waterfall

[Measurements](falls_edges_results.json) cover 640 adjacent pixel pairs
across four joins, with 1,024 grades per edge. An affected edge exceeds
its own graded camera peak at least once. A failed edge-grade counts
once even if many pose combinations exceed the corresponding peak.
The intermediate rows record successive solver designs. Only the
final solver is exposed as a compiler option.

| Pass | Affected edges | Failed edge-grades | Worst RGB excess | Boundary motion RMS | Aligned RGB RMSE | Bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Aggregate baseline | 441 | 395,095 | 54.04 | 16.86 | 7.182 | 900,854 |
| Remap moving inks | 226 | 160,806 | 30.58 | 15.97 | 7.219 | 902,835 |
| Reuse one ground ink | 214 | 146,300 | 30.58 | 15.94 | 7.222 | 907,326 |
| Add paired tones | 152 | 108,821 | 28.07 | 15.69 | 7.233 | 907,916 |
| Add a third tone | 144 | 98,689 | 23.14 | 15.66 | 7.248 | 908,858 |

All five runs passed 78,113,792 aggregate comparisons. The final
worst aggregate difference was −1.240 RGB levels. The largest remaining
individual excess is at (169, 89) and (169, 90), currents 1 and 3,
poses 2 and 1, grade 656. It reaches 71.650 versus 48.515 in the
graded camera reference. The earlier worst location at (128, 91)
and (128, 92) was part of the same join.

The final pass changed 483 of 925 distinct boundary pixels and zero
exterior pixels across 143 native samples. All 889 moving boundary
pixels and all 17,325 moving pixels across the painting retained
movement. Whole-frame aligned motion changed from 18.097 to 18.079.
Boundary motion RMS dropped by 7.2%. The latter weights each boundary
pixel equally over its owner's full cyclic period, including wrap.
This is a numerical tradeoff. The checks do not establish that the new
painting looks better or that a scene is flash-safe.

## How the solver chooses colours

The [solver](falls_edges.py) builds a graph with one vertex per measured
endpoint. It proposes up to 80 low-distortion colour maps for each
pixel. Each occurrence of the same ink receives the same replacement.
Proposals can reuse one existing base colour at that location, keeping
the layer count within the original budget. Holds and constant traces
stay fixed. A transition histogram checks movement over the full cycle.
Candidates must retain at least 80% of changes, 55–120% of motion RMS
and a cosine similarity of at least 0.55 between the original and
revised sequences of RGB differences.

The compiler grades the camera pairs and candidate inks with Blood.
For each grade it compares the strongest possible independent colour
pair against the strongest camera pairing at that exact location.
It rejects changes that increase an edge's worst positive excess or
turn a passing edge into a failing one. This does not forbid a
different individual grade from failing on an already affected edge.

The waterfall graph is a forest of 285 components. Dynamic programming
minimizes the summed squared excess and a per-failing-edge cost plus
local colour and motion distortion over the retained candidates. On
graphs with cycles, endpoints of omitted links stay fixed, restricting
the choices. This finite search cannot guarantee a global optimum
over all palette assignments. The compiler checks the aggregate noon
peak against its pre-balance value. Daylight verification remains
a separate check because local improvements can interact.

For a seam that persists through multiple frames, see the
[duration and severity pass](falls_dwell.md).
