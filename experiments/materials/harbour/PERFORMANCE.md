# One phase, two histories

The harbour and falls each use a local 24 Hz loop under a separate 16-minute
history. A split view needs two world states at the same instant. The local
layers are shared, so the comparator now composes them once, saves them in the
second output, and applies each branch in order. The caller supplies both
output buffers. The reader uses the same working buffer as a single draw.

## What stays idle

Both viewers already did no work when paused. While playing, the earlier
viewer queued a callback for every display frame and drew both histories at
each new local tick. The current viewer schedules the next local tick. With
the divider at either edge, it updates the exposed history. Moving the
divider or pausing fills in the other history at the current sample. The
difference canvas gets an image only while highlighting is enabled. Its
4,953,600-byte working image is allocated on first use.

The browser check injected a clock with 60 display callbacks per second.
Each active comparison window below represents one logical second. The
prior control is the viewer from research tip `8d930c5`.

| State | Prior callbacks | Prior canvas writes | Current callbacks | Current canvas writes |
| --- | ---: | ---: | ---: | ---: |
| Playing, one history exposed | 60 | 48 | 24 | 24 |
| Playing, split view | 60 | 48 | 24 | 48 |
| Playing, below the viewport | 60 | 48 | 0 | 0 |
| Paused, eight logical hours | 0 | 0 | 0 | 0 |

The current viewer also advanced eight logical hours plus 12.345 seconds
while scrolled out of view. There were no queued frame tasks or canvas
writes. Returning to the painting sampled the advanced phase. The viewport
transition used the browser's real intersection observer. Both viewers
requested the same five resources and ran the test disconnected after load.
These are scheduler and rendering-operation counts. They do not measure
display refresh, device sleep, eight hours of wall time, or energy use.

## Bounded changes on the falls

Six adjacent tint and add passes visit 176,692 pixel positions when active.
They cover 76,699 distinct pixels. The merged version partitions that union
by the set of effects that reach each pixel. It composes byte lookup tables
in the original order, with the original nearest-even clamp after each
operation. The result uses one pixel visit per active region. It retains a
list of the covered indices and builds replacement tables during a draw.

Propagating patches use a common alpha value within each row. Grouping by row
evaluates that value once, stops beyond the front and copies complete RGBA
words for rows that are fully covered. Partially covered rows use the same
floating point blend as the original.

The spatial write candidate marks every pixel that can change from any local
material or active world effect. Sixty-four pixel tiles cover those marks.
Merging touching spans produces 12 dirty rectangles on Kipinäkoski.
They submit 576,512 pixels per draw, 46.6% of the full 1,238,400 pixels.
This is the area supplied to Canvas 2D. An implementation can still upload
or composite a full backing surface. The option supplies no rectangles for
Talvisatama because the snow can travel outside the stationary effect masks.

Callers opting in to `{damage:true}` must paint one complete frame on a new
or reset target before writing only the returned rectangles. All rects use
native pixel coordinates. They are conservative across the two histories and
independent of branch order, so backward seeks can use them as well.

The public comparator now opens with `{damage:true}`. Its first frame for each
canvas is full-frame, then only the conservative rectangles are submitted. A
Chromium playback check over the waterfall wrote about 50.9% of the full-frame
pixel area per visible canvas on this run. This is a canvas upload-area
measurement, not a display or energy measurement.

## WebGL upload control

`webgl.mjs` is a deliberately small second host. It keeps the reader's RGBA
frame on the CPU, uploads it to one nearest-neighbour WebGL2 texture, and
composites that texture with one oversized full-screen triangle. On later
draws it uses WebGL2 unpack row/pixel offsets to upload the existing frame's
dirty rectangles directly; it does not allocate or copy a tile buffer. This
is an upload/compositing control, not a replacement for the room's decoder or
damage analysis.

The exact browser check used the pinned Kipinäkoski pack at 450,000,
690,000 and 810,000 ms, including both branches. It flipped `readPixels`
back to the room's top-down order and compared SHA-256 hashes against the
CPU frame. All three hashes matched exactly. The first draw submitted the
full 1,238,400 pixels in one upload; the two later draws submitted 576,512
pixels in 12 uploads each (46.6% of a full frame). Chromium reported the
`WebKit WebGL` renderer in this headless run.

This establishes pixel and upload accounting for one browser implementation.
It does not establish that WebGL uses less energy, that the GPU path is faster
on a particular device, or that GPU readback is a useful production operation;
the test reads back solely to make the output independently verifiable. A
real host should avoid that readback and measure presentation latency and
power on its target hardware.

## What ran faster

The observed times are median / 95th percentile milliseconds for the
complete draw and canvas writes. A scene and time window share the same 128
sample times across strategies. Each strategy was warmed for 30 draws and
measured in four repetitions, rotating the order between repetitions.
Chromium 158.0.8127.0 ran headlessly on a shared machine.

| Scene and window | Two separate draws | Shared local layers |
| --- | ---: | ---: |
| Harbour, passing wake | 10.80 / 25.9 | 7.90 / 16.5 |
| Harbour, still water | 10.50 / 32.2 | 7.60 / 16.7 |
| Falls, new log | 10.70 / 27.9 | 9.65 / 31.5 |
| Falls, low embers | 10.55 / 36.8 | 8.90 / 32.6 |

Both split paths write two full canvases. Paired drawing removes one
local composition pass and lowered all four medians. The falls with the
new log still showed a slower tail in this run.

| Single history on the falls | New log | Low embers |
| --- | ---: | ---: |
| Ordered passes and full canvas | 5.40 / 17.2 | 5.00 / 15.3 |
| Merged colour effects | 5.00 / 32.5 | 4.15 / 16.3 |
| Dirty rectangles | 4.40 / 15.5 | 4.80 / 14.3 |
| Row-grouped patches | 3.70 / 7.9 | 3.80 / 15.5 |
| All three candidates | 4.10 / 15.1 | 5.10 / 21.5 |

Row-grouped patches had the lowest median in both falls windows. They are
the default in the reader, including the static listening room. Pass
`{patchRows:false}` to recover the original per-pixel evaluation. The
table isolates the pair optimisation with original patches in both pair
paths. It isolates each single-history change before combining them.

Merged colour effects varied with the active operations. Dirty rectangles
showed a small gain here, but the earlier two-window trial showed no
repeatable gain despite the lower submitted area. Both stay opt-in.
The [timing data](optimization.json) separates drawing and canvas write
times. The clock stops at return from `putImageData`. These measurements
exclude display and compositor work and do not establish device power.

## Reproduce

Use the [pinned artwork build](README.md#build-and-see-it), including its
Python dependencies. The Node tests skip their pixel checks if optional
packs are absent. The Python browser tests need both packs and the Chromium
executable.

```sh
export TEST_CHROME="$(command -v chromium)"
node --test harbour.test.mjs
python viewer_test.py
python http_test.py
python schedule_test.py
python damage_test.py
python check.py --source "$LR" --full --colors merged --patch-rows --damage --pair
python measure.py --frames 128 --repeats 4 --output /tmp/harbour-performance.json
```

In a checkout containing the control commit, extract its viewer to make the
same clock comparison.

```sh
git show 8d930c5:experiments/materials/harbour/viewer.mjs >/tmp/harbour-viewer-before.mjs
python schedule_test.py --control /tmp/harbour-viewer-before.mjs
```

The reference check builds full-canvas hashes from the pinned Listening Room
compiler and compares them with Chromium readbacks at forward, backward,
wrapped and repeated seeks. All 2,640 hashes matched in the shown full test
with shared local layers, merged colours, row patches and spatial writes.
