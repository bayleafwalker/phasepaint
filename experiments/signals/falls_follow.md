# Follow moving detail across a shared contact

> Counts on this page use the first-passage limit, which rejects the
> recording itself. [Corrected counts](../../assurance/river/LIMIT.md) are lower. To reproduce the
> ones here, add `--limit first` to audits and `--seam-limit first` to
> builds.

Use `--follow-detail 35` on a [fitted contact strip](falls_contact.md)
when a moving highlight crosses the join. The compiler tracks
small patches of source texture and tries to carry their colour
error along with them. The painted pixels keep their clocks. The
existing Blood player reads the resulting ink spans with no tracker,
video or extra layers at runtime.

## Paint the strength

1. Build the strip with `--fit-shared --follow-detail 35`. Strength
   ranges from 1 to 100. Omit the tracking flag to recover the
   original contact fit.
2. Open `detail-coverage.png` and `detail-edits.png` over the painting
   at native resolution. Coverage shows where matching succeeded
   within the brush. Edits shows where the selected fit actually
   changed RGB. White represents all poses, black none. The square
   root of the fraction maps to brightness so infrequent edits remain
   legible.
3. Copy `detail-mask.png` and paint black to keep a location untouched
   by this pass, white for full strength, or grey to attenuate the
   effect. Save a single opaque 8-bit grayscale PNG at the working
   size. Supply the copy with `--detail-mask` when rebuilding into a
   fresh directory. Black pixels may still supply reference colours
   to other pixels. Use the hold map to exclude stationary material.

The two previews cover the selected profile and stay outside the pack.
A coverage mark can have no corresponding edit if retaining the old
ink best preserves motion or a locked neighbour constrains the fit.

## Reproduce the waterfall measurements

Use the [Collar recipe](falls_contact.md) with its authorized source,
`PLAYER` and compiler environment. Keep the existing paths for
`drift`, `bridge`, `collar` and `patch`.

```sh
export OPENBLAS_NUM_THREADS=1
work=$(mktemp -d)
build_tracked_waterfall() {
  output=$1
  shift
  python3 experiments/signals/falls.py "$source" "$output" --player "$PLAYER" \
    --streams 4 --frames 49 --braid-samples 152 --only-selected \
    --anchors experiments/signals/waterfall-anchors.json \
    --marks experiments/signals/waterfall.json --balance-edges --margins 2 10 0 \
    --transport small --individual-edges --edge-dwell --fit-shared \
    --contact-paths experiments/signals/contact-waterfall.json "$@"
}
build_tracked_waterfall "$work/35" --follow-detail 35
build_tracked_waterfall "$work/100" --follow-detail 100
build_tracked_waterfall "$work/masked" --follow-detail 100 \
  --detail-mask "$work/100/detail-edits.png"
python3 assurance/river/check_follow.py
python3 assurance/river/check_follow.py --source "$source" "$collar" \
  "$work/35" "$work/100" "$work/masked"
python3 assurance/river/outline.py "$source" "$drift" "$bridge" "$collar" \
  "$patch" "$work/35" "$work/100" "$work/masked"
for edition in "$work/35" "$work/100" "$work/masked"
do
  python3 assurance/river/daylight.py "$source" "$edition" --player "$PLAYER" --strict
  python3 assurance/river/daylight.py "$source" "$edition" --player "$PLAYER" --individual --dwell
done
```

## Method

The offline pass searches three pixels in each direction for a 3 × 3
luma patch. A proposed move must also match back to the exact start.
Matches require at least 12 levels of local range, at most 28 levels
RMS error and a squared error below 90% of the runner-up. Stationary
matches, held centres and matches to a different clock are discarded.
The source indices must be consecutive. That allows a route wrap
when the last pose really does precede the first in the recording.
A jump between distant passages contributes no match.

For each matched neighbour the compiler subtracts the source RGB
from the fitted RGB there, averages those residuals and adds them
to the source colour at the current pose. A second joint ink fit
penalizes deviation from this target. It pins every unmatched pose,
bounds the worst per-pair daylight excess against the previous fit
and checks cyclic motion against both earlier assignments. A pixel
that fails a motion guard is locked before resolving the contact.
Independent boundaries remain pinned. This is a local correspondence
model. It cannot infer an occluded highlight, long trajectories or
motion faster than the search radius.

## What improved, and what did not

The [native audit](../../assurance/river/follow-results.json) covers the
244 contact pixels of the waterfall's 139-pose third current. For a
matched pair of points it compares the change in painted RGB with the
change observed in the source along that movement. Lower RMS is
better. The compiler matched 8,604 distinct point pairs. A second
matcher used one-way 5 × 5 RGB absolute differences at offsets up
to four pixels. The separate column excludes every compiler pair,
leaving 12,381 pairs. This measures a different estimate on the same
clip. Neither matcher provides ground truth.

| Edition | Compiler pairs | Separate pairs | Local RGB error | Fixed-pixel change error | Changed pixel poses | Pack bytes |
|---|---:|---:|---:|---:|---:|---:|
| Collar | 15.417 | 16.397 | 14.564 | 19.314 | 0 | 905,491 |
| Strength 35 | 14.172 | 16.337 | 14.606 | 19.356 | 630 | 905,533 |
| Strength 100 | 13.112 | 16.279 | 14.666 | 19.456 | 1,287 | 905,701 |
| Strength 100 through the edits preview | 14.465 | 16.348 | 14.585 | 19.340 | 455 | 905,552 |

The strongest setting improved the compiler-pair error by 15% but the
separate-pair improvement was under 1%. It slightly worsened ordinary
colour and temporal accuracy. The smaller revision from the preview
mask cost 21,744 bytes against cached Collar. The two unmasked
settings cost 29,210 and 50,253 bytes in patches.

On the [same 804 sides](falls_contact.md#what-changed-on-river-hours)
over a 120-second day at 12 Hz, seed 71 and variation 100, every
edition had 596 joined samples and 126 severe joined samples. The
strongest setting reduced all excess samples from 7,420 to 7,400.
For comparison, Drift, Bridge and Patch had 501, 568 and 211 severe
joined samples. The strip already accounts for the difference.
Tracking did not further reduce this measure.

All three tracked editions retained all 17,325 moving pixels, four
independent clocks and the nominal 5,486,052-tick cycle. All 78,256,128
aggregate checks passed per edition. Individual checks still flagged
198 of 800 sides, compared with 199 in Collar. Native single-clock
sweeps checked every pose, and the audit compared the edited pixels
and previews against the permitted matches and mask. Small controls
cover repeated texture, motion into a blocked location, flat and
stationary images, cut transitions, a continuous wrap and damaged
inputs. Eye review is still needed before choosing an artistic default.

[Carry moving highlights into the current](falls_crest.md) with `--crest-paths`.
