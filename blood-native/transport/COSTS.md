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

Use a [camera route](crest-route.json) to compare the guarded crest against
the earlier Follow 35 painting. These are local files. The [measured
route](crest-cost.json) includes the compressed identities and receipts
without artwork.

```sh
cd blood-native/transport
runs=/projects/dev/_artifacts/phasepaint
python3 -B costs.py "$runs/crest-paths/guarded/demo.qfp.gz" \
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

The complete new pack takes 905,650 bytes. Updating a complete Follow 35
takes 15,351 patch bytes. Over ten visible observations, 13 removed or
inserted spans yielded 11 changed final pixels across the full frames.
Eight appeared in the crops. At sample 720, the one changed pixel lay
outside both camera crops. Revisits count again. These counts describe the
selected views and say nothing about whether an observer prefers the edit.

| Poses per group | Budget | Body bytes | Repeat bytes | Inflated bytes | Inflated again | Reassembled bytes |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4 | 1,400,000 | 652,652 | 227,772 | 3,758,144 | 1,323,080 | 8,900,416 |
| 4 | 3,200,000 | 424,880 | 0 | 2,435,064 | 0 | 7,335,104 |
| 12 | 3,200,000 | 1,016,390 | 299,466 | 5,953,936 | 1,759,648 | 19,910,632 |
| 24 | 4,200,000 | 1,797,458 | 894,721 | 10,635,232 | 5,309,512 | 26,224,224 |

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

## What reached Canvas?

The [browser receipt](crest-presentation.json) covers the same guarded
crest route at four poses per group with 1,400,000 bytes for decoded groups.
The local viewer and the replay share the Canvas presenter. It retains the
last crop, compares exact RGBA values and submits a single dirty rectangle
when pixels change. The viewer presents the full painting. The replay
also exercises cropped views.

Run from this directory with Playwright, Chromium and a native Blood
player supporting LFD1 sample streams. Set `CHROME` and `PLAYER` to the
executables.

```sh
python3 -B check_present.py "$runs/crest-paths/guarded/demo.qfp.gz" crest-cost.json
```

Headless Chromium 159 submitted 793,220 RGBA bytes across ten calls to
`putImageData`. The hidden stop made no call. Every canvas screenshot
matched a fresh native process rendering that exact sample and crop.
The browser's loopback reader counted 652,652 body bytes, 25 requests
and 17 evictions, matching the local replay. A separate six-pixel fixture
checks unchanged draws and a one-pixel change. The route itself mostly
resizes the destination, so it demonstrates no savings from sparse updates.

This check runs with GPU acceleration disabled. RGBA bytes describe
the requested Canvas rectangles. Internal browser copies, GPU traffic,
physical presentation timestamps, frame drops and power remain unmeasured.
Visibility is scripted at each stop. The screenshot check waits for two
animation callbacks before capture and makes no refresh-rate claim.

## Evict for the next view

The [Union and bank receipts](bank-receipts.json) compare two itineraries.
For a known itinerary, pass `--lookahead` to protect soon-needed groups.
The browser API accepts `prepare({ticks, futureTicks})` or
`prepare({phases, futurePhases})`. Supply up to 128 visible future samples
or phase vectors in visit order. Hints never cause prefetch or unpin a
required group. Evict the most distant next use first, breaking ties by
least recent use. Free scrubbing retains the original policy by default.
Different group sizes mean the hint policy may miss the cheapest plan.

On the crest route, moving from Guarded to Union took 42,748 patch bytes.
143 changed spans produced 83 changed pixels across the observations,
41 inside the crops. At a 1,400,000-byte decoded group budget the same
Union painting gave these results.

| Poses per group | Eviction | Requests | Body bytes | Repeat bytes | Inflated bytes | Rebuilt program bytes |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 4 | Least recent | 25 | 652,913 | 227,867 | 3,760,320 | 8,904,904 |
| 4 | Guided | 24 | 627,338 | 202,292 | 3,611,976 | 8,912,216 |
| 1 | Either | 17 | 160,395 | 0 | 822,008 | 2,787,520 |

Guided eviction saved one fetch and slightly increased reassembly.
One pose per group made a larger difference on these sparse seeks.
Both guided layouts matched the same ten native screenshot references.
Use the report's **Camera route** target to compare completed layouts
within a decoded group budget, including any per-request allowance.

### Inspect the shadowed bank

The [bank route](bank-route.json) visits samples 1371–1379, returns to
1375, holds it and examines seven by seven pixels centred at (151,139).
Use `--flow 71 100` to reproduce the Blood clock driver of the
[join review](../../experiments/signals/falls_join.md). This option
applies to the camera route only. Each sample uses the first integer
millisecond at or after its boundary. Both editions must be event-free.
The unmodified sample clock misses the edit at 1375.

With that driver, comparing native full frames at 1375 found a single
Relight change at (150,139), from RGB #5b5e60 to #3e4141. Retime kept
that frame and changed a pixel at each of 1377 and 1378. Against Union,
the patches took 8,209 bytes for Relight and 8,135 for Retime. One pose
per group took 291,850 and 291,859 body bytes respectively, each in
38 requests. At 1,400,000 decoded bytes, four poses per group cut
Relight to 15 requests but raised the body to 389,680 bytes.

The final Feather treatment (directory `priority`) kept the Relight
change and raised (151,138) from RGB #313637 to #4a4b4c. These were
the only differences from Union at 1375. Both were visible in the
seven by seven crop. Four visits to 1375 account for all eight pixel
differences in this route. The patch took 9,307 bytes. One pose per
group transferred 291,863 bytes in 38 requests, 13 bytes above Relight.
Four poses per group took 389,689 bytes in 15 requests at the same
1,400,000-byte decoded group budget.

All three one-pose layouts matched all 14 visible native references in
headless Chromium. Each submitted 553,156 bytes of Canvas rectangles,
zero on the held view. Estimates exclude the shared runtime. These are
scripted loopback seeks, with no display power or hardware timing result.

Run from this directory. The report HTML must be a fresh destination.

```sh
runs=/projects/dev/_artifacts/phasepaint/crest-paths
out=$(mktemp -d)
for rev in union retime relight priority; do
  base=union
  route=bank-route.json
  set -- --flow 71 100
  if [ "$rev" = union ]; then
    base=guarded
    route=crest-route.json
    set --
  fi
  pack="$runs/$rev/demo.qfp.gz"
  python3 -B costs.py "$pack" --base "$runs/$base/demo.qfp.gz" \
    --route "$route" --window 1 --step 1 --step 4 --step 12 \
    --cache-bytes 1400000 --cache-bytes 3200000 --lookahead "$@" \
    --html "$out/$rev.html" > "$out/$rev.json"
  python3 -B check_present.py "$pack" "$out/$rev.json" --step 1
done
```

Repeat Union without `--lookahead` for the default eviction baseline.
Use `--step 4` on the presentation command for its other screenshot run.

## What if the viewer changes direction?

[Three new routes](navigation.py) exercise Feather under seed 929 and
strength 84. They were held out of the crest and bank comparisons. The
walk advances one sample at a time while panning. A second path scrubs
out and back, hiding two stops. A third jumps across distant samples
and returns. Each route starts cold for each policy. Free navigation
gives the reader only the current pose. A scripted guide supplies the
remaining visible poses to rank eviction candidates. A regression test
branches after the third pose and checks that the free reader pays for
a return to an evicted group, even when a guide could have kept it.

[Measured body bytes](navigation.json) at one pose per group follow.
The 1,400,000 and 3,200,000 byte limits apply to decoded groups.

| Route | Visible stops | Smaller cache, free | Smaller cache, guided | Larger cache, either |
| --- | ---: | ---: | ---: | ---: |
| Walk | 32 | 690,209 | 502,842 | 502,842 |
| Reverse | 21 | 339,650 | 339,650 | 300,856 |
| Jump | 24 | 310,764 | 297,793 | 297,793 |
| Total | 77 | 1,340,623 | 1,140,285 | 1,101,491 |

The guide saved 200,338 bytes across the smaller-cache runs. The larger
cache eliminated the advantage at this grouping. Retaining more groups
also raised the program bytes rebuilt on the free walk from 40,297,976
to 58,041,704. Even guided eviction can increase rebuild work. On the
four-pose jump at the smaller budget, reassembly rose from 31,915,104 to
32,043,768 bytes while transfer fell from 1,732,841 to 1,355,804 bytes.

Headless Chromium replayed both smaller-cache walks over loopback.
The free walk made 99 requests and the guided walk made 70, counting
the manifest and group bodies. Every screenshot matched the corresponding
native Blood crop. Each walk submitted 524,288 bytes of Canvas rectangles.
All successful Node runs checked full-frame pixels and event membership
against the complete program. These results cover scripted sample visits,
without the desktop viewer's continuous-play prefetch or physical display
timing. The grouping comparison uses the same artwork for every route.

### Export a layout for the expected host

The selector adds body bytes and an optional allowance per request over
three cold visits. A group size must complete every route at the chosen
budget. The default chooses from free navigation only. Switch to
`--policy guided` for a scripted tour. The exported directory contains
the exact measured manifest and compressed pages. Its manifest digest
is in `selection.manifest`. No hints or itinerary are embedded.

```sh
pack=/projects/dev/_artifacts/phasepaint/crest-paths/priority/demo.qfp.gz
out=$(mktemp -d)
python3 -B navigation.py "$pack" --reports "$out/reports" \
  --export-pages "$out/pages" > "$out/summary.json"
for mode in free guided; do
  python3 -B check_present.py "$pack" "$out/reports/walk-$mode.json" \
    --step 1 > "$out/$mode.json"
done
```

One pose wins on body bytes here. With `--cache 3200000 --extra 20000`,
four poses win for free navigation, reducing requests from 149 to 89
but raising actual body bytes from 1,101,491 to 2,272,757. The allowance
is illustrative. The offline selection fits these paths and its accuracy
on future reader behaviour remains open.

## What does one request cost on a constrained link?

[Chromium timings](latency.json) cover the same three routes on Feather
with a 3,200,000-byte decoded group budget. Each timed stop starts at
the page reader, including cold open where applicable, and ends when the
Canvas presenter returns. The harness compares the full RGBA result with
an independent instance of the complete Blood Wasm painting after the
timer stops. All 1,848 frames matched. Free visits received only the
current stop. The guide could see the remaining visible stops.

The table reports the median of two sums in milliseconds. Each sum
covers all 77 visible stops from three cold opens. The second pass
reversed grouping and policy order. The model picks the layout with
the lowest predicted sum. Its objective can differ from reducing delays
on the slowest individual stops.

| Shared body rate and delay | Navigation | 1 pose | 4 poses | 12 poses | Pick charging every request | Pick charging batches |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 6 Mbps, 12 ms | Free | 2,724 | 4,164 | 7,607 | 1 | 1 |
| 6 Mbps, 12 ms | Guided | 2,741 | 3,840 | 5,677 | 1 | 1 |
| 36 Mbps, 60 ms | Free | 4,319 | 4,018 | 4,778 | 12 | 4 |
| 36 Mbps, 60 ms | Guided | 4,484 | 3,992 | 3,780 | 12 | 12 |

On the 36 Mbps free visit, charging full delay on every request picked
12 poses. Four saved about 760 ms in aggregate. The single-pose layout
still had a lower 95th percentile per stop, 82.8 ms versus 99.9 ms for
four. Both runs ranked the same winner in each of these four conditions.
The small sample and shared workstation limit timing precision.

### Price the download rounds

Use `--link MBPS DELAY_MS` to include a fixed delay per sequential
download round. Manifest and group zero each cost a round. A miss then
costs one round per batch of up to four concurrent fetches. Cache hits
cost none. The free one-pose visits needed 149 requests in 58 rounds.
The model adds total body bytes divided by the shared byte rate, plus
optional per-request bytes from `--extra`. It predicts network time
only. Decoder work, scheduling and Canvas copies explain part of the gap
between estimates and observed time. It matched the fastest grouping
in these runs. Use `--policy guided` only for an available itinerary.

```sh
pack=/projects/dev/_artifacts/phasepaint/crest-paths/priority/demo.qfp.gz
out=$(mktemp -d)
python3 -B navigation.py "$pack" --cache 3200000 --link 36 60 \
  --export-pages "$out/pages" > "$out/plan.json"
python3 -B latency.py "$pack" --rounds 2 > "$out/browser.json"
python3 -B latency.py "$out/plan.json" --compare "$out/browser.json"
# Recheck the recorded run without starting a browser
python3 -B latency.py navigation.json --compare latency.json
```

The Python server binds to loopback. Each request waits before headers
and shares a paced response queue with 16 KiB chunks. Chromium's
per-visit median time from request start to response start was typically
12.4 or 60.6 ms. Browser resource timings verified request and body counts.
The runtime and reference load outside the timing window. Reader groups
are cold on every visit. The benchmark excludes continuous prefetch,
physical display timing, GPU completion, public networks, TLS, loss and
mobile radio effects. It deliberately sends the next stop as soon as
validation completes. The 77-stop sums exclude time spent watching the painting.
