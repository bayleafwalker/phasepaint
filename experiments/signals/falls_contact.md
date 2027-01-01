# Let just the edge follow its neighbour

> Counts on this page use the first-passage limit, which rejects the
> recording itself. [Corrected counts](../../assurance/river/LIMIT.md) are lower. To reproduce the
> ones here, add `--limit first` to audits and `--seam-limit first` to
> builds.

Use `--contact-paths` when a shape crosses a painted boundary but the
two interiors should keep their own motion. The existing Blood pack
stores the new assignment in ordinary spans. The clock driver, player
and pack decoder need no changes.

## Author a strip

[Collar](contact-waterfall.json) sends the first three pixels of the
fourth current along its border with current three onto clock three.
[Patch](contact-window.json) restricts that choice to a rectangle.

```json
{"version":1,"contacts":[{"leader":3,"follower":4,"width":3,"rect":[140,120,23,45]}]}
```

Numbers start at one. Width is 1–32 pixel steps along the four-connected
grid. The first step includes follower pixels sharing a side with the
original leader. Further steps stay inside the follower and the optional
rectangle, specified as left, top, width and height in working pixels.
Omit the rectangle for the whole contact. Up to 32 strips can be
specified. Empty or overlapping strips, a lost leading side, consuming
an entire region and excessive fragmentation fail the build.

All original paths are selected before the assignment. The authoring
map and source binding remain intact. `clock-owners.png` shows the
physical clocks. Copy and edit the emitted `contacts.json` and supply
it explicitly on the next build. Choose either this mode or
[whole-region sharing](falls_share.md). `--fit-shared` fits the linked
pairs while pinning pixels touched by the new independent cut.
Changing the map can change the fitted palettes elsewhere. Only the
clock reassignment is local.

## Rebuild and verify

Use the [Drift environment and authorized local clip](falls_dwell.md).
Set `drift` and `bridge` to the independent and whole-region editions.
Run from the repository root with `PLAYER` pointing to the Blood player.

```sh
export OPENBLAS_NUM_THREADS=1
work=$(mktemp -d)
for name in waterfall window
do
  python3 experiments/signals/falls.py "$source" "$work/$name" --player "$PLAYER" \
    --streams 4 --frames 49 --braid-samples 152 --only-selected \
    --anchors experiments/signals/waterfall-anchors.json \
    --marks experiments/signals/waterfall.json --balance-edges --margins 2 10 0 \
    --transport small --individual-edges --edge-dwell --fit-shared \
    --contact-paths "experiments/signals/contact-$name.json"
  python3 assurance/river/daylight.py "$source" "$work/$name" --player "$PLAYER" --strict
  python3 assurance/river/daylight.py "$source" "$work/$name" --player "$PLAYER" --individual --dwell
done
python3 assurance/river/check_contacts.py
python3 assurance/river/check_contacts.py --source "$source" "$drift" "$work/waterfall" "$work/window"
python3 assurance/river/outline.py "$source" "$drift" "$bridge" "$work/waterfall" "$work/window"
```

## What changed on River hours

[Measurements](../../assurance/river/contact-results.json) cover 1,440
native frames at 12 Hz through a 120-second day, seed 71 and variation
100. The [outline check](../../assurance/river/OUTLINES.md) evaluates
the same **804 sides** on all four editions. That includes all 640
moving authored contacts and 164 additional interior sides split in
either localized edition. Severe means more than five RGB RMS levels
above the strongest recorded contrast at that location and light.
A joined sample counts a side touching another active side at a corner.

| Edition | Severe on original 640 | Severe on additional 164 | Joined on all 804 | Severe joined on all 804 | RGB error | Pack bytes |
|---|---:|---:|---:|---:|---:|---:|
| Drift | 1,172 | 1,883 | 1,307 | 501 | 7.259 | 909,915 |
| Bridge | 211 | 2,472 | 1,626 | 568 | 6.525 | 1,050,806 |
| Collar | 804 | 408 | 596 | 126 | 7.283 | 905,491 |
| Patch | 471 | 829 | 579 | 211 | 7.264 | 914,404 |

Collar had the fewest severe joined samples across the common set.
Patch had the fewest joined samples overall. Bridge had the lowest
aligned colour error and the fewest severe samples at the original
cuts. The 164 additional sides are ordinary interior texture in Bridge
and Drift, so these numbers measure contrast even where no seam
exists. They describe one shot, one schedule and two authored choices.
They do not establish which picture looks better.

Drift, Collar and Patch kept periods 132, 143, 139 and 138, with
identical captured passages and a nominal cycle of 5,486,052 ticks.
Bridge's three clocks have a nominal cycle of 238,524 ticks. These
are unvaried clock periods. Visible repetition is a separate question.

* Collar moved 342 pixels, leaving 836 moving independently on clock
  four. Patch moved 139, leaving 1,039. All 552 per-clock native pose
  sweeps in each four-clock edition kept every other clock fixed.
  Each localized edit lost two varying pixels and gained two compared
  with Drift. Motion RMS changed from 18.078 to 18.086 and 18.060.
* Across all grades and allowed clock pairs the aggregate check
  passed 78,256,128 combinations for Collar and 97,898,496 for Patch.
  The check groups contacts by authored pair and actual clock pair,
  including the new cut. The stricter individual test still flags
  199 of 800 sides for Collar and 135 of 712 for Patch. No blanket
  bound on individual pixels or the combined four-edition union follows.
* First paged transfers were 115,279 and 115,851 bytes compared with
  Drift's 115,629. Verified revision patches from Drift required
  619,904 and 616,059 bytes. An ownership edit can change enough
  fitted spans that an incremental update remains costly.

[Follow moving details](falls_follow.md) with an optional grayscale brush and per-pose contact tracking.
