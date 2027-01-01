# Choosing how to break a moving outline

> Counts on this page use the first-passage limit, which rejects the
> recording itself. [Corrected counts](../../assurance/river/LIMIT.md) are lower. To reproduce the
> ones here, add `--limit first` to audits and `--seam-limit first` to
> builds.

Use `--join-treatment` with the [joint fit](falls_join.md). These
offline controls leave the Blood player and clock assignments alone.

- `retime` swaps neighbouring poses cyclically at one location. It
  preserves that location's colour histogram exactly.
- `relight` redraws selected highlights using the existing layer inks
  and ground colour. A location can acquire a different shade.
- `feather` also follows bright isolated sides that remain when the
  line breaks. It remembers where neighbouring peaks coincided before
  either edit. Among equal reductions in possible joined samples, it
  favours pose pairs visited in the two-minute dwell profile.

The fit examines consecutive straight sides separating the same pair
of clocks. It skips holds, black brush destinations and pixels incident
on multiple cuts. Each side has a table of the maximum excess above
the camera envelope over all 1,024 grades. Two nearby maxima might
occur under different light. Treat their co-occurrence as a conservative
proxy. For shared clocks compare corresponding poses. For independent
clocks compare the Cartesian product. The search tries up to six edits
per location and never accepts an increased maximum or more severe
pose pairs on the selected side. It can miss alternatives involving
multiple coordinated sites, corners or curves.

Cyclic RMS movement must stay within 96–105% at each site. A reduction
in transition count or normalized direction agreement below 0.88
restores the incoming ink. These limits apply relative to the joint fit.

## River Hours replay

I replayed 1,440 graded native frames for each driver setting and
edition. Each entry counts severe joined sides on the same 804-side
union. The reference driver uses seed 71 and variation 100. Feather
uses this schedule as a tie-breaker, so the first column measures an
in-sample result. The other columns test different timing.

| Edition | 71 / 100 | 401 / 100 | 71 / 0 | Bytes | Changed pixel poses |
|---|---:|---:|---:|---:|---:|
| Joint control | 28 | 26 | 28 | 905,927 | 0 |
| Retime | 10 | 10 | 12 | 905,933 | 40 |
| Relight | 2 | 2 | 8 | 905,931 | 35 |
| Feather | 0 | 2 | 8 | 905,934 | 40 |

Zero here means no connected severe sides in this two-minute
reference playback. **533 isolated severe samples remain.** All
17,325 moving pixels stayed active. The aggregate daylight sweep
passed all 78,256,128 combinations for each edition.

All three versions touched nine sites each. The sites can differ.
The local RGB error measures every pose at the edited sites against
their camera paths. The movement ratio and normalized direction
agreement are minima across those sites. Native per-clock sweeps
confirmed no reduction in transition counts.

| Edition | Local RGB RMSE before → after | Movement ratio | Direction agreement |
|---|---:|---:|---:|
| Retime | 27.639 → 27.879 | 0.996 | 0.887 |
| Relight | 27.616 → 28.436 | 0.966 | 0.882 |
| Feather | 27.616 → 28.769 | 0.960 | 0.880 |

Retime kept the camera colours closest on this measure. Relight
cost less local accuracy than Feather while matching its joined
counts on the other two schedules. Use Feather when the authored
dwell profile matters. None is a universal default.

## The shadowed bank

I inspected three consecutive native frames at 12× nearest-neighbour
magnification. At tick 1375 the contact between (151,139) and
(151,138) looked like a short bright shelf against the shadow.
Retiming left the frame unchanged. Relight shortened the shelf by
darkening (150,139), but the selected side still exceeded the camera
envelope by 13.008. The first isolated-side pass made the same
mistake. Prioritizing the original paired poses then brought the
selected side to 9.292 levels **below** the envelope. Feather made
the end of the shelf less abrupt. The surrounding bank still looks
blocky at this magnification. At tick 1280 the brighter spray at
(177,113) changed from +7.763 to −22.303. These changes are small
within the complete picture. No audience study was performed.

The [camera delivery comparison](../../blood-native/transport/COSTS.md#inspect-the-shadowed-bank)
uses the same flow driver. A plain seek to sample 1375 misses the
edit. Canvas uploads measure submitted rectangles only.

## Reproduce

Use the [tracking recipe](falls_follow.md#reproduce-the-waterfall-measurements)
to define the function, player, source and comparison paths.
Use a fresh work directory.

```sh
build_bank() {
  folder=$1
  shift
  build_tracked_waterfall "$work/$folder" --follow-detail 35 \
    --crest-paths --join-guard "$@"
}
build_bank union
build_bank retime --join-treatment retime
build_bank relight --join-treatment relight
build_bank priority --join-treatment feather
python3 experiments/signals/falls_bank_test.py
python3 experiments/signals/falls_join_review.py "$source" "$work/edge" \
  "$work/union" "$work/retime" "$work/relight" "$work/priority" \
  --reference "$patch" --player "$PLAYER"
for folder in retime relight priority
do
  python3 assurance/river/daylight.py "$source" "$work/$folder" --player "$PLAYER" --strict
done
```

Open `edge/shadow.png` and `edge/improved.png`. Time advances across
columns. The rows follow the order of the four builds above.
