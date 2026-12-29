# What will a visit cost?

Run this locally with Node 24 and Python. Pick a fresh destination. The tour
opens at zero, jumps to one minute and 45 days, then returns to zero. Each
stop reads twelve consecutive samples. Change the itinerary with repeated
`--seek` sample numbers, `--window` and repeated `--step` group sizes.

```sh
python3 blood-native/transport/costs.py "$runs/islands-bridge/demo.qfp.gz" \
  --base "$runs/islands-drift/demo.qfp.gz" --html delivery.html > report.json
```

Open the HTML directly. Switch between opening, tour and complete copy.
Set a per-request byte allowance to see how sensitive the choice is. An
allowance of 20,000 bytes changes the Bridge tour winner from four poses
to twelve. This is a hypothetical cost, independent of latency.

| Painting | Single file | Smallest paged opening | Smallest paged tour | Smallest complete paged copy |
| --- | ---: | ---: | ---: | ---: |
| Inlet | 15,592 | 15,616 | 15,616 | 15,616 |
| Drift | 909,915 | 115,629 | 672,042 | 902,047 |
| Bridge | 1,050,806 | 127,529 | 689,987 | 1,042,164 |

[Receipts](cost-results.json) cover groups of 4, 12, 24 and 48 poses.
For both waterfalls the three paged minima come from 12, 4 and 48 poses
respectively. Send Inlet whole at these settings. A visitor holding the
exact compressed Drift can rebuild Bridge from 789,890 patch bytes.
The earlier Shoulder to Drift patch was 92,073 bytes. These patches start
from complete files. A viewer with a few groups in cache cannot apply them.

The browser reader runs in Node with local file responses. The report
counts the directory once and each compressed group once. Every visited
sample must reproduce the complete program's Wasm pixels and events.
The full reconstruction must match the decoded file digest. A patch
must restore the exact compressed target. The optional `--recovery FILE`
reports an independent file length without checking its contents.
Player downloads, cache eviction, metadata for revision delivery, headers,
hosting and CPU costs are outside these numbers. No source frames are embedded.

## Revisiting motion under pressure

The [Bridge return route](cache-tour.json) visits nine individual poses
including a 45-day jump and a reversal. The earlier tour used twelve
poses per stop. Each cache budget runs the real reader from cold.

```sh
python3 blood-native/transport/costs.py "$runs/islands-bridge/demo.qfp.gz" \
  --base "$runs/islands-drift/demo.qfp.gz" --window 1 \
  --seek 24 --seek 48 --seek 71 --seek 46656071 --seek 71 --seek 48 --seek 24 --seek 0 \
  --cache-bytes 2220000 --cache-bytes 3200000 --cache-bytes 4200000 \
  --html return.html > return.json
```

With a 2,220,000-byte decoded group budget, four poses per group
transferred 218,393 bytes. Twelve transferred 386,501. At 24 poses,
four evictions added 513,143 repeat bytes for a total of 1,067,206.
A 3,200,000-byte budget kept that same tour at 554,063 bytes. At
48 poses the stop at sample 48 alone needed 4,082,092 decoded bytes.
These are route-specific outcomes. The main cost selector assumes all
groups remain available. The return table shows the bounded runs.

## What did a brush stroke change?

Use a [camera route](crest-route.json) to compare the tracked crest against
the earlier Follow 35 painting. These are local files. The [measured
route](crest-cost.json) includes the compressed identities and receipts
without artwork.

```sh
cd blood-native/transport
runs=/projects/dev/_artifacts/phasepaint
python3 -B costs.py "$runs/crest-paths/tracked/demo.qfp.gz" \
  --base "$runs/waterfall-delivery/islands-follow35/demo.qfp.gz" \
  --route crest-route.json --window 1 --step 4 --step 12 --step 24 \
  --cache-bytes 1400000 --cache-bytes 3200000 --cache-bytes 4200000 \
  --html crest.html > report.json
```

Open **Follow the edit** and select a layout and decoded group budget.
The route goes from the overview into the moving contact, pans at the same
sample, returns to the overview and reverses. Each stop supplies an unsigned
64-bit sample, preferably a decimal string for interchange. An optional
`rect` gives integer x, y, width and height in painting pixels. The default
shows the whole frame. A stop with `"visible":false` skips the draw, fetch
and upload, holding the previous image and cache. Use 1 to 128 stops.
The route is separate from the seek windows above. Every visible stop
samples one instant regardless of `--window`.

The complete new pack takes 905,739 bytes. Updating a complete Follow 35
takes 23,598 patch bytes. Over ten visible observations, 38 removed or
inserted spans yielded 21 changed final pixels across the full frames.
18 appeared in the crops. At sample 720, one of two changed pixels lay
inside the 23 × 45 crop. Revisits count again. These counts describe the
selected views and say nothing about whether an observer prefers the edit.

| Poses per group | Budget | Body bytes | Repeat bytes | Inflated bytes | Inflated again | Reassembled bytes |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4 | 1,400,000 | 652,725 | 227,795 | 3,758,728 | 1,323,264 | 8,901,680 |
| 4 | 3,200,000 | 424,930 | 0 | 2,435,464 | 0 | 7,336,160 |
| 12 | 3,200,000 | 1,016,510 | 299,500 | 5,954,888 | 1,759,904 | 19,913,632 |
| 24 | 4,200,000 | 1,797,669 | 894,818 | 10,637,192 | 5,310,536 | 26,228,496 |

Four poses and 3.2 MB worked well here. A 24-pose group at that budget
could not complete the route. Even at 4.2 MB its repeated downloads
cost almost another complete pack.

- Each run starts cold. Body bytes include the manifest and repeat requests.
  Inflated bytes include successful group inflations, including repeats.
  Reassembly counts the full resident program each time a cache change
  builds a new Wasm view. A budget shortfall records the index or pose
  requirement and totals only the completed prefix.
- Source writes count the full clear and all active ink runs, including
  overpainting. Changed spans compare active layer ordinal, ink and run
  endpoints. A replacement counts as removal and insertion. Reordering
  layers can increase this measure. Comparing final RGBA catches visible
  colour changes, including changes to the clear colour. Revisions must
  agree on dimensions and sample rate.
- Cropping happens after the full Blood draw. Only the estimated upload
  changes with the crop. It covers the bounding rectangle of changed
  destination pixels, or the whole destination on open and resize.
  Actual GPU traffic, energy, device visibility and frame pacing remain
  separate measurements. The reader runs with local file responses.
