# Follow the bright crest into the current

> Counts on this page use the first-passage limit, which rejects the
> recording itself. [Corrected counts](../../assurance/river/LIMIT.md) are lower. To reproduce the
> ones here, add `--limit first` to audits and `--seam-limit first` to
> builds.

Add `--crest-paths` to a [tracked contact fit](falls_follow.md) to
let the edge of the edit move with a passing highlight. The original
contact fit stays in place. In each pose the compiler can adjust the
ink at a different set of nearby locations. Paint black in
`detail-mask.png` to protect a destination from both tracking passes.
The coverage and edit previews include both passes. The pack still
uses the existing Blood clock and span renderer.

This pass follows one adjacent recorded frame in either direction,
up to three pixels per axis. A crest must be at least six RGB mean
levels brighter than its location's mean over the capture. The match
must be reciprocal. Holds, contact sites, active cuts between clocks,
and discontinuities in the source route stay protected. The moving
footprint never changes which clock owns a pixel.

At the destination the compiler tries to preserve the colour difference
between the source and its fitted contact ink. Incoming matches that
meet at the same pose and site share one decision. Only a smaller
squared error against their mean can displace an ink, with at most
64 extra units of summed squared local RGB error. A whole site reverts
if its cyclic motion falls outside the shared fit's bounds on energy,
event count or correlation.

An earlier run passed those guards but **worsened adjacent contrast**.
The compiler now checks the sum of squared gradient errors over the
cycle on the four eligible same-clock sides of each changed site.
Sites of one checkerboard parity share no sides, so the first group
can commit together. The second group sees those decisions. Failing
sites revert for the entire cycle to retain their motion guarantees.
The parity order only schedules the fit. Playback has no checkerboard.

## River Hours

The comparison uses a fixed 320 × 180 capture, strength 35, the full
brush and the same four independent paths. The table scores native
pixels against the capture. Lower RMSE is better.

| Measure | Contact fit | Before gradient check | Guarded |
|---|---:|---:|---:|
| 2,036 highlight links | 15.264 | 13.436 | 14.468 |
| 8,604 compiler pairs | 14.172 | 13.727 | 13.973 |
| 12,381 separate RGB pairs | 16.337 | 16.319 | 16.328 |
| RGB at 579 candidate sites | 11.982 | 11.929 | 11.957 |
| Cyclic change at those sites | 15.877 | 15.819 | 15.843 |
| Contrast on 1,602 adjacent sides | 13.140 | 13.153 | 13.123 |
| Extra pixel poses edited | 0 | 265 | 140 |
| Compressed pack bytes | 905,533 | 905,739 | 905,650 |

The guarded pack grew by 117 bytes. Against the cached contact fit,
the [delivery report](../../blood-native/transport/COSTS.md#what-did-a-brush-stroke-change)
measured 15,351 patch bytes, down from 23,598 before the gradient check.

The highlight row uses the fit's internal correspondence score.
The remaining error rows use native frames. The separate matcher uses
one-way 5 × 5 RGB comparisons and excludes compiler pairs. The gradient
audit rejected the earlier run and accepted the guarded edition.
The check restored 82 sites and left edits at 91. The separate matcher's
gain is very small.

The daylight sweep passed 78,256,128 aggregate combinations. Across
the same 804 sides over 120 seconds, both strength-35 editions showed
7,414 excess samples, 596 joined samples and 126 severe joined samples.
The shifted interior cut contributed 408 severe side samples.
All 17,325 moving pixels remained active. These checks cover one clip
and do not establish whether the eye follows the join. Keep this
optional while reviewing the highlight and the downstream cut together.

## Reproduce

From the repository root use the source, paths, player and shell
function in the [contact workflow](falls_follow.md#reproduce-the-waterfall-measurements).
Use a Blood player with LFD1, phase streams and the optional day duration
argument to `--flow-stream`. The two output directories must be new.

```sh
build_tracked_waterfall "$work/35" --follow-detail 35
build_tracked_waterfall "$work/guarded" --follow-detail 35 --crest-paths
python3 experiments/signals/falls_crest_test.py
python3 assurance/river/check_follow.py
python3 experiments/signals/falls_crest_audit.py "$source" "$work/35" "$work/guarded" --player "$PLAYER"
python3 assurance/river/daylight.py "$source" "$work/guarded" --player "$PLAYER" --strict
python3 assurance/river/outline.py "$source" "$drift" "$bridge" "$collar" "$patch" "$work/35" "$work/guarded" --player "$PLAYER"
```

The audit targets clock three in this specific River Hours edition.
It sweeps clocks separately and checks ownership, source and pack
identity, allowed pose edits, endpoint previews and side error.
The small controls cover actual translation, frozen ink, a contrast
regression, blocked and masked sites, dim detail and missing options.

[Reduce severe joins on both boundaries](falls_join.md) with `--join-guard`.
