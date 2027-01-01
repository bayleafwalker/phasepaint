# The contrast a cut may show

Two currents of a waterfall play on separate clocks. Where they meet,
neighbouring pixels can differ more than they ever did in the recording.
The audits here count that excess. They need a limit: the strongest
contrast the recording shows between the same two pixels under the same
light.

Until 2 January 2027 the limit came from the first passage alone, 47
frames. The painting plays three passages per current, 143 frames in all.
Contrast that the camera recorded in the second or third passage counted
as a fault. The limit now uses every recorded frame that any passage
plays. The sides under test are still the 640 that move during the first
passage, so old and new counts compare like with like. All 143 frames
would add 33 sides.

## The recording must pass

[outline.py](outline.py) first plays the recording itself, along each
current's route, with both sides of every cut on the same clock. Then it
runs one side half a route late, as a broken cut would.

| Severe joined samples, four currents | First passage | Every frame played |
| --- | ---: | ---: |
| Recording, both sides together | 1,515 to 1,548 | 0 |
| Recording, one side late | 55,998 to 57,586 | 31,625 to 33,087 |

The old limit rejected the recording. The new one accepts it and still
catches a broken cut. The audit stops if a fair limit ever rejects the
recording.

## Corrected counts

Native playback, 1,440 samples, seed 71, variation 100. Severe means more
than five RGB levels over the limit. Joined means that a severe side
touches another one.
[The record](limit-results.json) binds each row to its pack.

| Edition | Sides | Severe, old | Severe | Joined, old | Joined |
| --- | ---: | ---: | ---: | ---: | ---: |
| Islands | 640 | 6,654 | 1,547 | 1,069 | 117 |
| Daylight margins | 640 | 6,493 | 1,487 | 961 | 106 |
| Individual | 640 | 4,463 | 270 | 1,382 | 8 |
| Duration, called Drift | 640 | 1,172 | 194 | 66 | 8 |
| Shared path, not fitted | 640 | 3,160 | 604 | 702 | 42 |
| Bridge | 640 | 211 | 53 | 0 | 0 |
| Patch | 712 | 508 | 115 | 28 | 12 |
| Collar | 800 | 1,201 | 210 | 126 | 0 |
| Collar with the joint fit | 800 | 585 | 115 | 28 | 0 |
| Retime | 800 | 583 | 115 | 10 | 0 |
| Relight | 800 | 563 | 110 | 2 | 0 |
| Feather | 800 | 522 | 105 | 0 | 0 |

Three conclusions change.

- The individual repair looked harmful, since joined samples rose from 961
  to 1,382. They fall from 106 to 8.
- The duration repair looked like the rescue, from 1,382 to 66. Joined
  samples stay at 8. Severe ones fall from 270 to 194.
- Retime, relight and feather were built to break up joined outlines in
  the joint fit. It has none, on any of the three test schedules.

The whole-border scan keeps its conclusions. Plain Islands exceeds the
corrected limit 2,000 times in 78,113,792 and the daylight margins never
do. Of the five-current runs, editable fails 544 times, graded 24 and
sunlight never.

The [synthetic crossing](OUTLINES.md) still fails. Its recorded duration
edition has 4,246 severe joined samples, against 5,515 under the old limit.

## What the limit cannot see

`motion` in the report correlates the change in light from one sample to
the next on both sides of a cut. `weighted` counts a side by how much it
moves. `median` treats all moving sides alike.

| 640 authored sides | Weighted | Median |
| --- | ---: | ---: |
| Recording | 0.68 | 0.63 |
| Drift | 0.05 | 0.04 |
| Bridge | 0.69 | 0.06 |
| Collar | 0.59 | 0.06 |

Drift stays within the camera's contrast almost everywhere, yet its two
sides move as strangers. Bridge and Collar share a clock where the water
moves most. Collar moves the break inward: on its 160 new sides the
weighted value is 0.07. Contrast is close to solved. Shared motion is
not.

## Building with the corrected limit

`falls.py` aims its edge repairs at the same limit, so it was too strict
as well.

| Edition | Colour error | Bytes | Severe | Joined |
| --- | ---: | ---: | ---: | ---: |
| Drift, first passage | 7.259 | 909,915 | 194 | 8 |
| Drift, every frame | 7.227 | 907,344 | 210 | 8 |
| Collar, first passage | 7.283 | 905,491 | 210 | 0 |
| Collar, every frame | 7.258 | 902,201 | 549 | 0 |

The corrected target leaves more of the recording's colour alone. Collar
pays for that mostly at one place, between (153,141) and (153,140). That
side is severe in 298 samples, by up to 6.5 levels. Before, it was severe
in 14, by up to 17.7. Scaling the allowed contrast down by 5 to 20% did
not remove it.

`--transport trim` then drops [hidden paint](../../blood-native/transport/TRIM.md):
876,959 bytes for Drift and 870,408 for Collar, with the same audit results.

## Reproduce

```sh
python3 assurance/river/outline.py "$source" "$edition" --player "$PLAYER"
python3 assurance/river/check_daylight.py
python3 assurance/river/check_outline.py
```

Pages written before this correction quote the old counts. To reproduce
them, add `--limit first` to an audit and `--seam-limit first` to
`falls.py` and `crossing.py`. Day, Drift, Collar and the three crossing
packs rebuild byte for byte that way. Several audits at once need
`OMP_NUM_THREADS=1`, because some NumPy builds ignore
`OPENBLAS_NUM_THREADS`.
