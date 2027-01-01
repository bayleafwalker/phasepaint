# Does excess contrast form a line?

> Counts on this page use the first-passage limit, which rejects the
> recording itself. [Corrected counts](LIMIT.md) are lower. To reproduce the
> ones here, add `--limit first` to audits and `--seam-limit first` to
> builds.

A bright seam can travel while no single pair of pixels stays over its
limit. The [tracker](outline.py) measures the sides of neighbouring
pixels on the moving ownership boundaries. A side is active when
its RGB RMS contrast exceeds the strongest observed contrast of that
same pair under the same light. A severe excess is over five levels.

Each sample joins active sides that meet at a pixel corner. Branches
and junctions between different currents count as connected. Size
counts unit sides including branches. A joined sample counts one
active side in a group of at least two. A joined frame counts once
even with multiple groups. A joined track can stay on one side or
move to a touching side on each successive frame. Every step must be
in a group of at least two, with no gaps or wrap around the record.
The longest track follows a dynamic program over directed time. It
can switch branches but cannot jump across a long group in one frame.

## Native results

The three editions apply aggregate balancing, then individual peak
repair, then [duration repair](../../experiments/signals/falls_dwell.md).
Each edition played 1,440 frames through Blood `--flow-stream` at
12 Hz, seed 71, variation 100, a 120-second day and no holds. Every
boundary pixel in every frame matched an independent composition of
native `--crop-stream` poses, the Blood Wasm phase driver and the Wasm
ink table. They share Blood functions, so this is a cross-check on
sampling, grading, ownership and composition. It cannot catch every
shared implementation error.

| [Waterfall](outline-river.json) | Joined samples | Joined frames | Largest group | Longest joined track |
|---|---:|---:|---:|---:|
| Daylight margins | 2,681 | 781 | 7 | 2 |
| Individual | 3,650 | 1,393 | 5 | 81 |
| Duration | 317 | 142 | 4 | 2 |
| Daylight margins, severe | 961 | 351 | 6 | 2 |
| Individual, severe | 1,382 | 667 | 4 | 11 |
| Duration, severe | 66 | 29 | 2 | 2 |

The individual repair reduced the number of severe samples overall
but increased severe samples sharing a corner. Its longest joined
track started at sample 581 on the side from (153,126) to (154,126)
and persisted for 6.75 seconds. The duration repair reduced the
longest joined track to one sixth of a second. A single fixed-edge
excess can still last 71 samples. All 17,325 moving pixels retained
the compiler's motion bounds across both revisions. The audit covered
640 sides touching 925 pixels.

| [Crossing](outline-crossing.json) | Joined samples | Joined frames | Largest group | Longest joined track |
|---|---:|---:|---:|---:|
| Aggregate | 61,273 | 1,423 | 18 | 47 |
| Individual | 42,284 | 1,415 | 11 | 54 |
| Duration | 34,834 | 1,407 | 14 | 54 |
| Aggregate, severe | 24,611 | 1,049 | 17 | 14 |
| Individual, severe | 6,528 | 760 | 9 | 9 |
| Duration, severe | 5,515 | 792 | 9 | 6 |

The available local project footage contained only one cleared shot.
The additional control generates opposing amber and blue pulses on
interlaced bands. A zigzag cut splits their continuous movement
between two independent clocks. It deliberately strains the assumption
that two halves of a moving structure can separate. The audit covered
201 sides touching 202 pixels. All 25,500 moving pixels retained their
motion bounds. The duration repair left the longest joined track at
54 samples, increased maximum group size from 11 to 14 and spread
severe groups over 32 more frames. Even without requiring neighbours,
the longest severe track grew from 35 to 49 samples.

All three versions of this control **fail** the independent aggregate
daylight check. Of 6,969,344 combinations each, respectively 4,985,350,
2,336,898 and 1,520,631 exceed the reference. The last repair still
exceeds it by up to 2.722 levels. The next comparison should keep
continuous structures on one clock through the crossing or move the
cut away from them. These are geometric measurements on one driver
profile and one synthetic stress case. Perceptual visibility, other
recordings and arbitrary playback schedules remain open.

## Reproduce

From the repository root, use the compiler environment and native
player in the [duration recipe](../../experiments/signals/falls_dwell.md).
Set `base`, `shoulder` and `drift` to the three local waterfall directories
in chronological order. The second block needs no external clip.

```sh
export PLAYER="$player" OPENBLAS_NUM_THREADS=1
python3 assurance/river/outline.py "$source" "$base" "$shoulder" "$drift"
```

```sh
threads=$(mktemp -d)/crossing
python3 assurance/river/crossing.py "$threads"
python3 assurance/river/check_outline.py --source "$threads/crossing.mkv" --folder "$threads/drift"
python3 assurance/river/outline.py "$threads/crossing.mkv" \
  "$threads/base" "$threads/shoulder" "$threads/drift"
for edition in base shoulder drift
do
  python3 assurance/river/daylight.py "$threads/crossing.mkv" "$threads/$edition"
done
```

The check flips one blue bit in an observed native frame and requires
the replay check to catch it. Without arguments it runs geometry and
tracking controls, including exhaustive path enumeration for all 512
three-side, three-frame masks. JSON editions follow input order and
include digests, the largest group's pixel corners, the first and last
sides of a longest track and its zero-based start sample. Coordinates
are at 320 × 180 before display scaling.

[Shared path results](../../experiments/signals/falls_share.md) cover the same original boundaries after multiple regions move to one physical clock.

[Localized contact audit](../../experiments/signals/falls_contact.md) compares the original sides and the union of newly introduced cuts across four editions.

The [detail tracking audit](../../experiments/signals/falls_follow.md) compares matched and fixed-position changes on native contact poses, with independent RGB matching and mask checks.
