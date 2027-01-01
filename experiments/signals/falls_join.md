# Keep the crest moving across both cuts

> Counts on this page use the first-passage limit, which rejects the
> recording itself. [Corrected counts](../../assurance/river/LIMIT.md) are lower. To reproduce the
> ones here, add `--limit first` to audits and `--seam-limit first` to
> builds.

Use `--join-guard` after the [moving crest fit](falls_crest.md) for a
waterfall with dark outlines along the currents. The compiler changes
the timing of existing pixel colours on both the original painted seam
and the shifted clock boundary. It adds no layers or runtime operations.

The cost of a candidate depends on the clock across each side. A
neighbour on the same clock contributes exactly its ink at that pose.
An independent neighbour contributes its entire pose distribution.
For each ink pair the compiler computes RMS contrast in all 1,024
Blood daylight grades, subtracts the source maximum at that grade,
and averages a penalty for positive excess, squared excess and
especially excess over five. This pass uses no seed or playback
schedule. The earlier dwell pass still uses seed 71.

The solver visits sites in raster order and updates each neighbour's
context before the next decision. A replacement must lower the total
incident risk for its pose and justify the change against the camera
and current painting. Each location keeps its own subset of inks.
The solver tries a complete cyclic edit, then salvages smaller changes
in order of benefit if needed. Cyclic RMS motion must remain within
80–110% of its incoming value, at least 90% of colour changes must
remain and normalized motion agreement must reach 0.85. Holds,
constant sites and black areas of the tracking brush stay fixed.
The detail previews describe the preceding tracking pass.
`joinGuard` in the selected trial describes the final pass.

## What broke and what helped

On River Hours, accepting only complete site replacements on the
independent cuts left **126** severe joined side samples. Larger
penalties and partial repairs reduced that to **108**. The strong
remaining line near (154, 125) was on a shared contact. Adding
synchronous costs on those contacts reduced the count to **28**.

Each run below uses 1,440 native frames over 120 seconds and the same
804 sides, including the additional Patch control. An excess of more
than five RGB RMS levels over the camera envelope is severe. A join
counts each severe side sharing a corner with another severe side
in that frame. Multiple sides can belong to one visible incident.

| Seed / variation | Excess side samples | Severe side samples | Severe joined samples | Frames with severe joins |
|---|---:|---:|---:|---:|
| 71 / 100 | 7,414 → 5,641 | 1,212 → 596 | 126 → 28 | 60 → 14 |
| 401 / 100 | 7,247 → 5,528 | 1,143 → 536 | 114 → 26 | 53 → 13 |
| 71 / 0 | 7,417 → 5,652 | 1,193 → 583 | 134 → 28 | 64 → 14 |

The guarded crest control weighed 905,650 bytes. The new pack weighs
905,927 bytes. On 151 altered locations, 1,142 pixel poses changed and
native RGB error against the corresponding camera paths fell from
21.621 to 21.414. All 17,325 moving pixels remain active. The aggregate
daylight check passed 78,256,128 combinations. Individual outliers
remain possible. The mean ink penalty cannot guarantee every side or
every instant improves.

## Looking at the changes

I inspected three consecutive native frames at 12× nearest-neighbour
magnification for each witness. The largest crest-only change at
sample 37, (180, 139), raises a dark pixel from RGB (62, 63, 60) to (91, 94, 96) along a
thin grey trickle. The final pass preserves that edit. This comparison
used ungraded `--crop-stream` samples 36–38. In the graded replay at
tick 1286, (153, 125), the shadowed ledge has a less abrupt tip.
Excess on the selected side fell from +13.425 to −15.757. At tick
1375, (151, 139), a sharp stair step remains next to a dark vertical
gap. The side still measures +13.008. The crops show local differences
and substantial underlying pixelation. They do not establish that
a viewer would prefer the full animation or notice each repaired join.

## Repeat the comparison

Use the [tracking recipe](falls_follow.md#reproduce-the-waterfall-measurements)
to define the function, source, player and comparison folders. Use
a fresh work directory. All review images stay beside the local builds.

```sh
build_tracked_waterfall "$work/guarded" --follow-detail 35 --crest-paths
build_tracked_waterfall "$work/union" --follow-detail 35 --crest-paths --join-guard
python3 experiments/signals/falls_join_test.py
python3 experiments/signals/falls_join_review.py "$source" "$work/review" \
  "$work/guarded" "$work/union" --reference "$patch" --player "$PLAYER"
python3 assurance/river/daylight.py "$source" "$work/union" --player "$PLAYER" --strict
python3 assurance/river/outline.py "$source" "$drift" "$bridge" "$collar" \
  "$patch" "$work/guarded" "$work/union" --player "$PLAYER"
```

The review script checks independent clock playback, ink support and
held pixels. Its JSON rows list edition, seed, variation and the four
counts above. The contact sheets show successive frames left to right
and editions top to bottom. The improved sheet selects the largest
excess drop among resolved joins. The remaining sheet selects the
largest surviving excess. A third sheet appears for newly joined sides
if any occur on the reference replay.

[Compare retiming and repainting on the shadowed bank](falls_bank.md).
