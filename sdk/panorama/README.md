# The Bells of Hestvik

A boat passes the headland as the village windows light up beneath a copper spire. The sail and its broken reflection move together. Follow the pennant, the smoke behind the roofs or a single lit window. Move the boat while holding the surface ripples still.

This original panoramic landscape uses **PN01**, a bounded list of shapes, materials and clocked translations. [The authoring script](painting.mjs) generates the painting deterministically. Only the resulting data and [the reader](index.mjs) are needed to draw it. The scene supplies no functions, external references, shaders or code. This is a separate representation from The Night Mail's reviewed shader. It does not import arbitrary panoramas or imply photographic detail at every zoom.

Run these from the repository root with Node 24. Sharp is needed only for PNG previews.

```sh
node sdk/panorama/panorama.test.mjs
node sdk/panorama/preview.mjs /tmp/fjord.png 0 fit
node sdk/panorama/preview.mjs /tmp/chapel.png 555 town
node sdk/panorama/preview.mjs /tmp/boat.png 331 boat
```

```js
import {painting} from './sdk/panorama/painting.mjs'
import {openPanorama} from './sdk/panorama/index.mjs'

const scene = openPanorama(painting())
const renderer = await scene.createRenderer()
const request = {
  sample: 555n,
  phases: {boat: [1, 2]},
  viewport: {x: 44400, y: 8880, width: 20640, height: 8640},
  outputWidth: 1720, outputHeight: 720
}
console.log(renderer.estimate(request))
const output = new Uint8Array(1720 * 720 * 4)
renderer.draw(request, output)
renderer.close()
scene.close()
```

Without a destination the returned RGBA8 view can be overwritten by the next draw. A canvas renderer requires a dedicated opaque 2D context. Each renderer owns one output-sized scratch buffer or ImageData, plus bounded scan conversion and command storage. No world-sized raster or tile server is required.

## Wire contract

The first four bytes are ASCII PN01. The rest is one UTF-8 JSON array. Use UTF-8 without a byte order mark. Numeric tokens use JSON integer
syntax with no fractional or exponent part. The title permits up to
160 UTF-16 code units, excluding unpaired surrogates, ASCII controls and
DEL. Clock names are unique and match `[a-z][a-z0-9-]{0,47}`. Each period
is 1 through 10,000,000 samples and offsets are 0 through 10,000,000.
The rate is 1 through 240 Hz. Width and height are positive. Local
coordinates have absolute value at most 4,000,000. Paths contain 1–64
pairs. Groups and the paint directory are nonempty. Rectangles and
ellipses have strictly positive extents. Polygons have 3–64 vertices.
The waterline lies strictly inside the world. Amplitude ranges from
zero to world width and row pitch from one to world height. All coordinates use authored world units. Lists have fixed arity except paths and polygon vertices.

```text
scene   [title,width,height,hz,clocks,paints,before,mirror,after]
clock   [name,periodInSamples]
paint   [rgb0,rgb1,top,bottom,opacity,clock,offset]
group   [clock,offset,[x0,y0,x1,y1,...],shapes]
shape   [paint,0,left,top,right,bottom]     rectangle
        [paint,1,left,top,right,bottom]     ellipse
        [paint,2,x0,y0,x1,y1,x2,y2,...]    even-odd polygon
mirror  null or [waterline,clock,amplitude,rowPitch]
```

Clocks and paints are zero-indexed. Both group lists may be empty.
Each group contains at least one shape. The coordinate component limit
counts shape geometry across both lists. A paint requires bottom ≥ top.
Clock −1 selects a static gradient for a paint or the first position for
a group. A mirror always requires a clock.

For a period n, the phase step is the unsigned 64-bit sample modulo n.
A PR01 hold p/d replaces this with `floor(p*n/d)` before any offsets.
For other signed rational inputs reduce p modulo d into [0,d) first.
Use mathematical floor even for negative displacements.

For a group with m coordinate pairs, let
`q = ((step + offset) mod n) * m`. Take pair A at `floor(q/n)`
and its successor B, wrapping at m. Translate each axis by
`A + floor((B-A)*(q mod n)/n)`. Add that translation to the
shape coordinates. Subtract the vertical translation from the
sampled source row to obtain local y for the material.

RGB values are packed 0xRRGGBB numbers. Opacity is 1–255. A static material interpolates along local y from top to bottom, holding endpoint colours outside. Equal endpoints in y select rgb0. A clocked material cycles between colours with a triangular weight over its period. Compute a byte weight before mixing. For a static gradient use
`floor(255*(y-top)/(bottom-top))` clamped to 0–255, or zero when
top equals bottom. For a clocked paint use
`floor(255*triangle(phase+offset,period)/period)`. For each channel
mix A toward B at weight u as `floor(((255-u)*A+u*B+127)/255)`. Then
mix the current destination toward that result using opacity as weight. The opaque output starts black.

A pixel on each axis samples `origin + floor((2*i + 1)*extent/(2*output))`. Rectangles and intersection intervals include the low edge and exclude the high edge. Polygons pair sorted intersections, rounding each crossing upward. Ellipses test cell centres in their enclosing box. Transcendental-free path and polygon operations use integer inputs. For an ellipse row y let v = (2y+1−top−bottom)/(bottom−top).
The two x crossings are ceil((left+right−1 ± (right−left)√(1−v²))/2)
using double precision. For polygons consider each edge at the integer
row y in its half-open vertical interval. Ignore horizontal edges.

The before groups draw in order. When enabled, a second pass draws those groups below the waterline in reflected coordinates. For receiver row y, sample source row `2*waterline - 1 - y`. Let k be the integer number of row pitches below the waterline. For modulus n and active phase s, evaluate two triangle waves at s plus the low unsigned 32 bits of k times 31237 and 571 respectively. A triangle at q is `n - abs(2*(q mod n) - n)`. Add `floor(amplitude*(2*a + b - 1.5*n)/n)` to the source x. The after groups then draw normally. This single mirror pass has no recursive dependencies. A camera showing only reflected sails can evaluate the source outside its viewport.

## Costs and tests

The parser permits up to 3 MiB of data, four million units per axis, 32 clocks, 2,048 materials, 2,048 groups, 20,000 shapes, 64 vertices per polygon and 300,000 coordinate components. Output is capped at 3,440 × 1,440. Before drawing, charge the clear and each projected shape's bounding rectangle to the write budget. For each pass, discard translated bounds horizontally outside the
camera expanded by twice the mirror amplitude on reflected passes only.
For each sampled source row in the half-open vertical bounds charge
min(output width, ceil(shape bounding width × output width / viewport width))
writes. Charge one edge per such row for rectangles and ellipses and one
per polygon vertex per such row for polygons. Reflected work counts separately. A failed estimate leaves the destination intact. These counts exclude parsing, sorting, presentation and storage overhead. Hosts can lower maxBytes, maxDecodedBytes, maxWidth, maxHeight, maxPixels, maxSourceWrites and maxEdges. The latter two default to 320 million and 12 million. Unsupported views can exceed these ceilings even for valid input. See [viewport deadlines](#viewport-deadlines) for scheduling.

The 68,800 × 28,800 scene contains 8,121 shapes, 61 translation groups and 11 clocks at 24 samples/s. Its 361,207 bytes compressed to 130,340 bytes with gzip level 9. This excludes the reader. Deliver plain PN01 bytes to the reader after any HTTP decompression.

At sample zero the maximum-size overview estimate was 65,590,113 writes and 1,674,703 edge visits. One local Node 24 software run recorded median draw times of 14.2, 24.2 and 57.7 ms at 860 × 360, 1720 × 720 and 3440 × 1440. Each used three warmups and eleven timed draws stepping by 57 samples. These measurements omit display and energy. Full-resolution playback did not sustain 24 draws/s in that run.

The tests cover malformed commands, limits, independent views, a maximum-time seek, four exact overlap checks, phase override and a changed sail visible only through its reflection. The [standalone replay suite](../independent/#portable-conformance-corpus) compares Python with native and JavaScript draws. An external specification-only decoder and broader hardware testing remain open.

## Static delivery

Run `node sdk/build.mjs /tmp/paint` and serve that directory over HTTP. Open `fjord.html` to play the 130,530-byte PP01 edition through the shared element. Its browser host caps the backing width at 1,720 pixels. The standalone reader accepts PN01, while the SDK also handles gzip and PP01 discovery. The browser uses JavaScript. The [native library](../native/#spatial-playback) reads the same decoded data with Blood and C.

## Viewport deadlines

Call `renderer.nextChange(request)` with the same viewport and output
dimensions used to draw. It returns an absolute sample or null. Renew the
request after a camera, resolution or phase change. The JavaScript PN01
reader builds a dependency list for one destination. It tests sampled
columns and rows against each shape's entire translation envelope. It
includes sources above the mirror line and expands the horizontal reach
by the maximum ripple displacement. Overlays never enter the mirror.

The cached list references at most 2,048 paths and 2,048 paints. Within
one path segment, each integer coordinate is monotone. Within a half turn
of a colour ramp, each channel is monotone. A binary search takes at most
24 iterations per dependency for the largest allowed period. A segment
end, obscured shape or empty part of a bounding box may wake early.
A moving ripple affecting a possible reflection conservatively wakes
every sample. Held inputs suppress their own deadlines.

Run `node sdk/panorama/deadlines.test.mjs` to compare each proposed
sleep with unconditional draws. A synthetic 96-sample cycle requested
nine draws on a reflection-only crop and one on an empty crop. Tests
also cover material changes, missed path knots, resizing, pinned phases,
a ten-million-sample period and the end of unsigned 64-bit time. These
are scheduling checks on the portable JavaScript reader. The native SDK checks the same deadlines with [shared fixtures](../native/check-panorama.mjs).

## Reusing fixed spans

The JS rasterizer keeps up to 64 signed crossings in one typed buffer
per draw. Opaque runs shorter than 12 pixels use direct stores. On a
repeated camera with at least 10,000 estimated edge operations, the
renderer can record opaque, fixed, unclocked spans in destination
coordinates. Replay retains command order. Clocked materials, moving
paths, translucent shapes and mirrored passes still evaluate live.
The renderer discards cached runs on a camera or output size change.
Work admission counts every command as before.

Set `limits.maxSpanCacheBytes` on SDK open or `maxSpanCacheBytes` on
the direct PN01 options. Zero disables reuse. The default 1 MiB cap
applies to typed array storage per renderer. The index takes eight
bytes per shape and each span takes twelve bytes, up to 65,536 spans.
If the budget runs out during a shape, the renderer draws that whole
shape normally. These figures exclude JS object overhead and the output.

Run `node sdk/panorama/bench-spans.mjs` to compare disabled and enabled
caching. To include the scan conversion changes in the comparison, pass
a trusted earlier module as the argument. Each pair alternates drawing
order at the same sample and compares every byte, including five warmup
pairs. The following run used Node 24, 40 measured pairs per view and
the baseline from `8271e85`. Times are milliseconds without Canvas.

| View | Earlier median | Updated median | Earlier p95 | Updated p95 |
| --- | ---: | ---: | ---: | ---: |
| 1280 × 535 overview | 16.27 | 8.38 | 29.01 | 16.17 |
| 3440 × 1440 overview | 53.28 | 33.15 | 87.97 | 48.91 |
| 640 × 360 reflection crop | 3.91 | 3.27 | 4.38 | 4.35 |

The [device check](../#checking-playback-on-a-device) also ran in
separate headless Firefox profiles at 1280 × 535 over samples 0–59.
In updated, earlier, earlier, updated order the submission p95 values
were 26, 23, 37 and 26 ms. Median draws were 16, 21, 22 and 17 ms.
Every deadline p95 rounded to zero. The earlier 72 ms result varied
substantially on rerun. Physical presentation remains unmeasured.
The updated ultrawide CPU p95 still exceeds 41.67 ms at 24 Hz.

## Nested transparent spans

At sample 389 the Hestvik ultrawide overview drew 5,889,876 pixels
inside translucent ellipses during direct painting and 4,361,019 more
during reflection. This counts repeated writes to the same pixel.
Concentric washes often cross a row of identical destination colours.

The JS renderer remembers one uniform interval per screen row during
consecutive translucent commands. It invalidates that information on
any opaque command, including a cached command. The Blood kernel returns
the last known uniform interval to the native host, including on an
opaque fill. Both paths reuse one exact integer blend only when the
entire next span is inside that interval. Otherwise the ordinary loop
checks each prior colour. The interval lives for one draw. Its storage
costs 12 bytes per output row in JS and a fixed 5,760 bytes on the native
stack. No extra scene bytes or changes to the public ABI are required.

The paired test below compares the previous default (`c6d8a37`) with
the new default. The native harness includes admission and checks every
byte, with five warmup pairs and 40 measured pairs for each resolution.
Use trusted libraries built for the local machine. Leave assertions enabled.

```sh
git show c6d8a37:sdk/panorama/index.mjs > /tmp/previous-pn.mjs
node sdk/panorama/bench-spans.mjs /tmp/previous-pn.mjs
node --input-type=module -e 'import {painting} from "./sdk/panorama/painting.mjs"; import {writeFileSync} from "node:fs"; writeFileSync("/tmp/fjord.pn",painting())'
clang -std=c11 -O2 sdk/native/bench-panorama.c -ldl -o /tmp/bench-pn
/tmp/bench-pn /tmp/fjord.pn /tmp/previous-libphasepaint.so sdk/native/out/libphasepaint.so
```

Supply the earlier shared library from a previous SDK build. The following
paired runs used the same 3440 × 1440 camera and sample sequence. Each
cell gives earlier and updated milliseconds. Host load varied between
runs. These are CPU draw times without presentation.

| Host and run | Median | p95 |
| --- | ---: | ---: |
| Node 24, first | 32.95 → 26.59 | 41.41 → 44.74 |
| Node 24, second | 56.65 → 42.29 | 67.75 → 49.72 |
| Node 24, pinned to CPU 3 | 57.58 → 51.15 | 67.78 → 61.00 |
| Node 24, final | 31.32 → 24.55 | 32.01 → 25.69 |
| Native Linux, first | 36.05 → 29.20 | 37.40 → 30.67 |
| Native Linux, second | 37.20 → 29.63 | 62.64 → 51.39 |

Median time improved in each pair. The first Node p95 regressed and
several runs exceeded the 41.67 ms budget for 24 Hz. A fixed frame rate
therefore remains an open question under contention. See the [native
corpus](../native/check-panorama.mjs) for mixed background checks with
a moving opaque bar, mirrored rows and both extreme output dimensions.

Full browser submissions are a separate measurement. The local headless
Firefox device check on samples 0–59 gave a 49 ms overview p95. Setting
both camera output fields to 3440 and 1440 for the full world gave
54 ms median draw, 139 ms submission p95 and 76.31 ms mean callback
interval. The largest deadline query was 1 ms. The software compositor
reported a framebuffer warning. The verifier reproduced both reports
across all 120 samples. This run establishes a browser performance
problem. It cannot isolate canvas transfer cost without a paired
same-browser render into memory.

## Parallel browser playback

Build the static SDK with `node sdk/build.mjs /tmp/paint` and serve that
directory over HTTP. For a PN01 painting, opt into parallel rendering with
the web component. The component defaults to synchronous playback and
a 1720-pixel width ceiling for PN01. Requesting workers raises that
ceiling to 3440 pixels, subject to the display and 1440-pixel height cap.

```html
<script type="module" src="./element.mjs"></script>
<phase-paint src="fjord.pp" workers="4" autoplay></phase-paint>
```

The host loads trusted module workers from the SDK. It emits
`workerfallback` and uses synchronous playback if startup fails. Loading
an unsupported scene still follows its original rendering path. The
single-file offline reader remains synchronous. Applications with a
custom render loop can open the same PP01 or decoded PN01 bytes directly.

```js
import {openParallelPanorama} from './panorama/parallel.mjs'
const view = await openParallelPanorama(bytes, {canvas, workers: 4})
try {
  const request = {sample: 331n, phases: {boat: [1, 3]}}
  await view.draw(request)
  console.log(view.nextChange(request))
} finally {
  view.close()
}
```

Set the canvas backing dimensions before drawing. Without a canvas,
`await view.draw(request, target)` fills a caller-owned RGBA8 array.
Omitting both allocates the returned `rgba`. Await the frame before
resizing, changing the destination or submitting another draw. An
overlapping request fails immediately. Closing terminates the workers
and rejects unfinished work. A worker failure or mid-frame resize
closes the pool. Reopen to recover.

The host validates the complete work estimate before dispatch. Each of
one to four workers holds parsed geometry and a reusable transferable
row buffer. Together the active buffers hold one output frame. The
span cache allowance is divided across workers. Each worker also has
its own runtime, geometry and command list. The component retains the
original scene for fallback. Use synchronous playback when memory is
tight. A band includes its global row offset and full destination height,
so scaling and reflected sources use the original sample lattice. The
host waits for all bands before submitting them to Canvas 2D.

### Earlier equal-height measurements

Open `bench-parallel.html` in the static build or run
`node sdk/check-parallel.mjs` with Playwright and Chromium. Each pair
draws the same 3440 × 1440 sample in alternating order on separate
animation callbacks. Five warmup pairs precede twenty measured pairs.
The direct time includes rasterization and putImageData. Parallel
time includes preflight, worker dispatch, rendering, transfers and
Canvas calls. These are elapsed submission times. Physical presentation
and total CPU time across threads remain unmeasured.

| Headless browser | Workers | Direct median / p95 ms | Parallel median / p95 ms |
| --- | ---: | ---: | ---: |
| Chromium | 2 | 56.3 / 60.3 | 45.1 / 49.9 |
| Chromium | 3 | 31.2 / 46.4 | 26.5 / 51.7 |
| Chromium | 4 | 43.2 / 52.2 | 30.7 / 35.3 |
| Firefox | 2 | 62.5 / 90 | 67.5 / 104 |
| Firefox | 3 | 56 / 85 | 44 / 66 |
| Firefox | 4 | 72 / 86 | 39.5 / 57 |

In the four-worker pairs the direct median raster and Canvas calls
were 42.15 and 0.9 ms in Chromium and 71 and 1 ms in Firefox. Median
band submission took 0.8 and 2 ms respectively. The graphics stack can
defer work beyond those calls. A repeat Chromium run measured 25.7 ms
direct and 14.8 ms parallel median with four workers. Compare each pair
within its own run. Firefox reported a software compositor warning.
Two workers slowed Firefox, and four still missed 41.67 ms at p95.

The packaged comparison checks exact canvas and output bytes on odd
sizes, held phases, reflected crops, the last sample, a single output
row and a full ultrawide witness. It checks budget rejection before any
target write, concurrent calls, shutdown, resize, pause and startup
fallback. The row test separately assembles an uneven crop out of order.

### Balancing worker load

Workers remain opt-in. When enabled the default partition is now
`work`. Pass `partition: 'equal'` to `openParallelPanorama` to use
equal-height bands instead. A completed draw returns the boundaries
as `cuts`, including row zero and the exclusive end.

The planner charges the full draw budget before dispatch. It estimates
relative time with one difference array of at most 1,441 doubles.
Each active command adds 48 units per row, 12 per edge and one per
potential opaque pixel or four per translucent pixel. Reflected rows
contribute to their destination. These weights are heuristics. The
planner splits the cumulative estimate into approximately equal shares,
keeping at least one row per worker. It keeps previous boundaries when
their estimated peak is within 15% of the new split to avoid discarding
cached spans for small changes.

In a local run the four-worker overview split at rows 686, 956 and
1141. For 48 overlapping translucent rectangles confined to the first
288 rows, it split at 74, 147 and 221. The last two tests on the timing
page compare these policies using caller-owned buffers. They compare
every byte of every pair outside the timed interval. Values below are
median / p95 milliseconds.

| Headless browser and input | Equal | Weighted |
| --- | ---: | ---: |
| Chromium overview | 13.95 / 14.5 | 11.15 / 13.6 |
| Chromium strip | 5.5 / 6.2 | 2.2 / 3.2 |
| Firefox overview | 23 / 23 | 18 / 20 |
| Firefox strip | 15.5 / 17 | 6 / 6 |

In the same run the direct and weighted Canvas comparisons gave these
times. Compare within each pair since workstation load varies.

| Browser | Workers | Direct | Weighted |
| --- | ---: | ---: | ---: |
| Chromium | 2 | 29.90 / 32.3 | 18.25 / 18.8 |
| Chromium | 3 | 30.45 / 31.5 | 13.2 / 15.5 |
| Chromium | 4 | 30.05 / 31.5 | 11.4 / 13.2 |
| Firefox | 2 | 47.5 / 48 | 33 / 34 |
| Firefox | 3 | 47.5 / 49 | 23 / 24 |
| Firefox | 4 | 48 / 48 | 19 / 22 |

The direct Firefox four-worker control spent a median 47 ms drawing
and 1 ms submitting. The parallel host spent a median 16 ms waiting
for the workers and 2 ms submitting. Total elapsed time includes
preflight. The results describe these workloads on one machine.

### Submission deadlines and CPU cost

Use `render-width="3440"` to override the PN01 width ceiling independently
of worker count. This is a cap. The component still fits the available
width at the current device pixel ratio and limits height to 1440.
Add `stats` to receive a `framesubmit` event on each completed draw of
the playback loop. Its detail includes the BigInt sample, hz, backing
width and height, visible elapsed time at selection (`selectedMs`),
the time from that selection point to callback entry (`callbackLagMs`) and
elapsed draw time including worker waits (`submitMs`). Events omit
repeated callbacks where nothing is drawn. A gap in sample numbers can
be deliberate on a held view.

```sh
taskset -c 0-3 node sdk/bench-cadence.mjs
taskset -c 0 node sdk/bench-cadence.mjs
```

This Linux benchmark uses Playwright, Chromium and the static component
at 3440 × 1440. Run the two commands sequentially on available logical
CPUs. Each launches a fresh browser. The browser and its children inherit
the process affinity. Restricting them to one logical CPU forces threads
to share it. It does not simulate a phone. After eight warmup submissions
per configuration, the harness observes at least 48 sample intervals.
It now runs 0, 2, 4, auto, auto, 4, 2 and 0 in that order. The original measurements below predate auto. Here 0 means direct.

The Hestvik overview requests a change every sample. Submission is late
when its elapsed completion time reaches the next 24 Hz sample boundary.
Skipped slots count separately. The CPU estimate sums changes in process
CPU seconds reported by Chromium's SystemInfo.getProcessInfo, including
worker threads and other browser activity. The harness requires the same
process IDs at both ends. Short-lived processes between snapshots can be
missed. Measurement boundaries include controller overhead. Timings cover
browser submission only. Physical display, power and battery impact remain
unmeasured.

| Logical CPUs | Workers | On time / 98 | Skipped | Late | CPU ms per submission |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4 | 0 | 90 | 0 | 8 | 30.51 |
| 4 | 2 | 98 | 0 | 0 | 34.69 |
| 4 | 4 | 98 | 0 | 0 | 36.22 |
| 1 | 0 | 95 | 0 | 3 | 32.14 |
| 1 | 2 | 69 | 1 | 28 | 33.30 |
| 1 | 4 | 47 | 1 | 50 | 34.33 |

One local run aggregated both windows per configuration. CPU cost per
submission divides summed process CPU by submitted frames. In the
four-CPU run two workers met the same number of deadlines as four for
less CPU time. On one CPU the synchronous renderer led on both measures.
This is why the web component keeps parallel playback opt-in.

An earlier direct scheduler submitted 97 of 98 samples late on the
four-CPU setup. Its timer ignored time already spent drawing. The
component now settles the clock after drawing and the deadline lookup,
then allows 12 ms for the browser to schedule a callback. A deterministic
control in `sdk/conformance.mjs` advances the clock by 26 ms during draw
and 2 ms during lookup. The old synchronous host then waited a further
41.67 ms. Both paths now request the next callback immediately for this
case. The regression also checks the event's sample and measured cost.

A repeat on CPUs 0–3 delivered 77 of 98 direct submissions on time.
All 21 late calls came in one of the two direct windows. Both worker
counts again met 98 of 98 deadlines. The two-worker run consumed 33.88
CPU ms per submission and four consumed 36.73. A short run with no
misses gives limited evidence about sustained playback.

### Adaptive browser playback

Use `workers="auto"` on the element or pass `{workers:'auto'}` to
`load` with a canvas-backed PN01 renderer. Await each draw before
submitting another. Pass an output buffer to retain the pixels. With
`stats`, the element reports the actual count in `framesubmit.detail.workers`.
Fixed counts and the synchronous default are unchanged.

When the browser reports one logical CPU, auto uses direct rendering
throughout. Otherwise it opens two workers alongside the direct view.
The views split the span cache allowance equally. Each keeps its own
output storage, so switching can retain two frames of RGBA plus the
canvas and parsed scene copies. Use direct mode on memory-constrained
hosts. At 2560 × 1080 pixels or more the pool draws first. Smaller views
start direct. These thresholds are tunable host policy.

The selector times groups of seven real draws and ignores the first
seven worker timings for startup. When direct draws take at most 52%
of a sample interval it stays direct. Otherwise it compares medians
and prefers workers if they save over 12%. After a comparison it normally checks
again after 98 draws or sooner on large timing shifts. Wide views keep a stable pool running while its median takes at most 52% of the interval. The first seven direct draws in wide mode also count as warmup. A comparison
uses successive requests with potentially different content, so rapid
camera changes can confound it. No sample is replayed for calibration.
The controller sees submission duration only. It cannot infer energy
or display timing.

One paired Chromium run at 3440 × 1440 and 24 Hz, across 98 slots
per mode, gave the following on-time submissions.

| Logical CPUs | Direct | Two workers | Four workers | Auto | Auto CPU ms per submission |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 96 | 31 | 46 | 91 | 28.67 |
| 4 | 54 | 98 | 98 | 98 | 36.53 |

Auto stayed direct on one CPU and used two workers on four. Fixed two
workers cost 34.90 CPU ms per submission on four CPUs. The short windows
include run-to-run variance even on the same path. An earlier selector
that always started direct and immediately compared cold workers met
84 of 98 slots on four CPUs. The current startup choice avoids that
comparison on this workload. These windows exclude the initial eight
draws and end before the periodic recheck.

`node sdk/check-parallel.mjs` separately drives two switches with
synthetic timing and real browser workers. It compares all RGBA bytes
and wake deadlines against direct playback over 42 moving camera
requests including a held clock and the maximum sample. Sustained
changes in device contention still need measurement.

### Adaptive output resolution

For panoramas where cadence matters more than fine detail, opt in with
`quality="auto"`. Set the display width in CSS so the page layout stays
fixed while the backing resolution changes.

```html
<style>phase-paint, phase-paint canvas { display: block; width: 100% }</style>
<script type="module" src="./element.mjs"></script>
<phase-paint src="fjord.pp" workers="auto" quality="auto" autoplay stats></phase-paint>
```

The element preserves the full world rectangle. It selects 100%, 75%
or 50% of each initial output dimension. Six late submissions in 24
draws lower the grid one step. Recovery requires four consecutive
24-draw windows without late submissions, each with at least 20 draws
projected to fit 82% of the interval at the next grid by pixel count.
This estimate can be conservative for scenes dominated by geometry.
The player counts lateness from the sample boundary, including the
delay before the callback. Static and paused time cannot drive recovery.
The default grid stays fixed. Use fixed resolution for exact reproduction
of a saved view. Smaller grids sample different world coordinates.

For a custom PN01 host, pass `resize:true` to `createRenderer` with a
canvas, or to `openParallelPanorama`. Supply `outputWidth` and
`outputHeight` on each draw. The renderer validates the new output before
resizing. The worker path waits for all bands before changing the canvas.
The browser test checks every channel at three output sizes, including
a camera move, a held phase and both worker transitions. It also checks
that invalid output widths leave the previous dimensions intact.

Run the Linux Chromium benchmark with four available logical CPUs.

```sh
taskset -c 0-3 node sdk/bench-cadence.mjs --changing
taskset -c 0-3 node sdk/bench-cadence.mjs --changing --quality
```

Each invocation keeps one player running through three windows of
about eight seconds. Only the test browser's renderer processes change
affinity. The harness verifies their ancestry and affinity and reports
each run of consecutive draws at the same worker count and width.
The initial browser concurrency hint stays at four.

One local headless run per configuration at 24 Hz, showing on-time
submissions divided by observed sample slots, including skipped slots.

| Host and grid policy | Four CPUs | One CPU | Four CPUs restored |
| --- | ---: | ---: | ---: |
| Chromium fixed 3440 × 1440 | 193/193 | 158/193 | 193/193 |
| Chromium adaptive | 192/193 | 165/193 | 190/193 |
| Firefox fixed 3440 × 1440 | 85/194 | 0/195 | 41/196 |
| Firefox adaptive | 182/194 | 189/195 | 193/193 |

Chromium used both 2580 and 3440 pixels during restriction and ended
at full width. Firefox went down to 1720 × 720 during the initial window
and remained there. At 17 ms median per draw after recovery it still
lacked the estimated headroom to increase resolution. The Firefox run
used a separate local Marionette harness and changed affinity for the
whole test browser process tree. Firefox reported a software compositor
framebuffer mapping warning. Treat these as local submission observations.
The two browsers used different harnesses. Physical display timing,
visual acceptability and energy consumption remain open.

## Portable frame costs

A serial renderer created without a canvas can paint straight into
four-byte-aligned caller storage. For example, allocate an ImageData
once and pass its data to every draw. Unaligned views still work via
scratch and a copy. A canvas-bound renderer continues to own its image.
Only the prefix covering the requested output is written.

```js
const view = await scene.createRenderer()
const frame = ctx.createImageData(1280, 535)
function present(sample) {
  view.draw({sample, outputWidth: frame.width, outputHeight: frame.height}, frame.data)
  ctx.putImageData(frame, 0, 0)
}
```

With the native SDK built, run from the repository root with Playwright
and Chromium available. Set CHROME to use a local Chromium executable.

```sh
clang -std=c11 -O2 -Wall -Wextra -Werror sdk/native/bench-portable.c \
  -Lsdk/native/out -lphasepaint -Wl,-rpath,'$ORIGIN' -o sdk/native/out/bench-portable
node sdk/panorama/bench-portable.mjs
```

The [native harness](../native/bench-portable.c) times full PN01 draws
in a resident Linux process. The [browser harness](bench-portable.mjs)
alternates direct and borrowed-buffer draws at the same sample. Each
direct frame, copied frame and canvas readback must match the native
RGBA digest. Set PP_BAD_PORTABLE=1 to inject a channel error at sample 1.
Both runs matched all 90 requests, including five warmups per grid.
Timings exclude hashing, pipe transfers and scene opening.

Median wall milliseconds over 40 adjacent samples per grid in two local
x86-64 runs with headless Chromium 159. Each column pair follows run order.

| Grid | Native draw | Browser direct | Browser draw plus copy | Copy alone | Canvas submit | Readback |
| --- | --- | --- | --- | --- | --- | --- |
| 1280 × 535 | 9.29 / 9.48 | 7.6 / 7.4 | 7.7 / 7.6 | 0.1 / 0.1 | 0.1 / 0.2 | 0.9 / 0.9 |
| 3440 × 1440 | 27.91 / 29.15 | 29.9 / 29.2 | 30.4 / 30.25 | 0.85 / 0.85 | 1.1 / 1.0 | 6.3 / 6.2 |

The direct path avoids copying 19,814,400 bytes per ultrawide frame.
Rasterization dominated both runs. Host contention varied substantially,
with ultrawide native p95 reaching 73.6 ms. These measurements cover
serial full draws only. Forced readback can change browser acceleration
and stalls the pipeline. Physical presentation, retained updates,
parallel workers and power need separate measurements.

## Retaining panorama rows

For serial PN01 playback use `<phase-paint updates="auto" …>` or call
`const {pixels, rowsDrawn, pixelsDrawn} = view.updatePanorama(request)`. The renderer
owns the returned RGBA bytes. Treat them as read-only until the next draw
and use `pixels.slice()` to keep a frame. Call `view.invalidate()` after
external writes, canvas clears or context restoration. The element handles
restoration. Ordinary draws and changes of camera or grid rebuild the
picture. Parallel workers continue to use full bands.

Each request passes the full draw budget before any output changes.
The renderer keeps previous clock steps, evaluated colours and reflected
row origins alongside the existing image. It marks both footprints of
a moving shape, compares rounded ripple offsets and clears a mark when
a stable opaque rectangle spans the row including the ripple margin.
Dirty rows replay the original composition order. The canvas receives up
to two [horizontal regions](#horizontal-damage) between the first and
last dirty rows, or no upload when everything holds. Each region may
contain unchanged rows between moving areas.

With all clocks running the initial browser implementation recomposed a
median 1,384 of 1,440 rows. Tracking damage cost more than it saved.
When at least 90% of pixels require work, the serial reader now uses full
draws for up to 15 subsequent consecutive samples before checking again.
Holds and nonconsecutive requests cancel the shortcut. This is a cost
heuristic. It can cause extra draws during a newly quiet interval.

Rebuild the harness above, then repeat with `PP_CLOCK=boat` and
`PP_CLOCK=tide` to hold all other clocks at zero. The retained path
also checks every frame against the native digest. Local Chromium 159
median wall milliseconds for 40 updates after five warmups follow.
These earlier measurements use whole rows at revision `5a44040`.
The retained column includes detection. Both columns exclude canvas
submission. Rows count recomposition, including deliberate full draws.

| Running clocks | Grid | Full | Retained | Median rows |
| --- | --- | ---: | ---: | ---: |
| Boat | 1280 × 535 | 7.70 | 5.60 | 188 |
| Boat | 3440 × 1440 | 31.05 | 19.60 | 508 |
| Tide | 1280 × 535 | 7.50 | 6.20 | 194 |
| Tide | 3440 × 1440 | 31.90 | 23.15 | 522 |
| All | 1280 × 535 | 7.85 | 8.00 | 535 |
| All | 3440 × 1440 | 31.35 | 30.55 | 1440 |

The tide rows show a repeat run. The earlier ultrawide run had medians
of 71.4 and 24.55 ms with full-draw p95 at 194.5 ms. Even the repeat
reached 98.6 ms at p95. The retained measurement follows the two full
draws, so warm caches may help it. Treat small differences as unresolved.
All three workloads matched the native reader at both grids. The offline
element check also reads back the retained canvas after repeated and
reversed seeks and checks that a repeated sample triggers no upload.

## Horizontal damage

Serial retained playback records the left and right limits of both the
old and new footprints of each moving shape. It includes the full ripple
margin around each edge of a stationary reflected rectangle when only
its horizontal displacement changes. Moving shapes use their entire
footprint plus the margin. The calculation uses the same pixel-centre convention as
the rasterizer. One signed difference array needs four bytes per output
column plus four bytes, at most 13,764 bytes per tracked update. A prefix
scan finds the outer extent and the largest untouched gap. For a gap of
at least 32 pixels the renderer clips to two disjoint strips. Smaller
gaps share one upload. Below 32 pixels wide the renderer uses whole rows.

The clear, cached opaque runs, gradients and translucent spans all use
the same clip. The two strips share one traversal of polygon edges.
Full-frame work limits still apply. The bounds are conservative across
rows, so a hidden change can widen another object's update.
`pixelsDrawn` counts the recomposed area, including unchanged pixels
inside it. Submitted area can be larger because each rectangle spans
the intervening clean rows as well.

Run the comparison from the repository root with a local copy of the
earlier reader. Only supply trusted reader code.

```sh
git show 5a44040:sdk/panorama/index.mjs > sdk/native/out/rows.mjs
node sdk/panorama/bench-strips.mjs sdk/native/out/rows.mjs
```

The [comparison](bench-strips.mjs) alternates reader order every sample
and compares every pixel read back from the two canvases. Use
`PP_BAD_STRIP=1` to inject a difference in the gap. The synthetic scene
has two objects under a translucent wash. Other cases use the unchanged
panorama. Each case measures 40 updates after five warmups at 3440 × 1440.
Wall time includes tracking, drawing and Canvas submission. Readback is
outside the timer and can affect browser acceleration. These headless
Chromium 159 measurements do not establish presentation latency or power.

Two local runs, showing median milliseconds and median canvas pixels
submitted per update. All 180 canvas comparisons matched in each run.

| Motion | Whole rows, ms | Clipped, ms | Whole rows, pixels | Clipped, pixels |
| --- | --- | --- | ---: | ---: |
| Separated objects | 8.90 / 9.20 | 1.70 / 1.90 | 4,953,600 | 358,800 |
| Boat | 19.70 / 18.90 | 9.45 / 9.20 | 1,761,280 | 154,112 |
| Tide | 21.70 / 21.45 | 20.80 / 21.00 | 1,795,680 | 1,795,680 |
| All clocks | 29.65 / 30.05 | 29.55 / 30.90 | 4,953,600 | 4,953,600 |

The separated case used two uploads, together taking a median 0.2 ms
in both runs versus 1.2 ms for the earlier single upload. Boat motion
used one narrower upload. Full-width motion saw no reduction in area
and the all-clock timing difference changed sign across runs.

## Load a region before disconnecting

Use [PI01](regions.mjs) when the first view covers a small part of a
panorama. The SDK build writes both `fjord.pp` for whole-file playback
and `fjord.pi` for host-managed reads. A host that lacks HTTP byte ranges
can use the ordinary PP01 file. No change to a PN01 renderer is required.

```js
import {openRegions, rangeSource} from './panorama/regions.mjs'
import {openEdition} from './request.mjs'

// Supply the byte length of this exact build from the host's catalogue.
async function water(length) {
  const source = rangeSource(length, range =>
    fetch('./fjord.pi', {headers: {Range: range}}))
  const book = await openRegions(source, {maxCacheBytes: 262144})
  const cut = await book.region({
    viewport: {x: 23920, y: 18360, width: 10240, height: 5600},
    outputWidth: 256, outputHeight: 140, sample: 0n
  })
  const scene = await openEdition(cut.media)
  const renderer = await scene.createRenderer()
  try {
    const view = scene.restore(cut.record)
    return renderer.draw({...view, phases: {boat: [1, 2]}}).slice()
  } finally {
    renderer.close()
    scene.close()
  }
}
```

For local bytes supply `{length: bytes.length, read: (i,n) => bytes.subarray(i,i+n)}`.
For a File or Blob use `length: file.size` and return a Uint8Array
from `file.slice(i,i+n).arrayBuffer()`. The function can be asynchronous.
The HTTP adapter expects 206 with an exact Content-Range and identity
encoding. It cancels ignored ranges, oversized responses and invalid
headers. A host controls cancellation and retries through its callback.

Keep the resulting `media` (PN01) and `record` (PR01) **together**.
Use the saved world rectangle or a rectangle within it. Output size,
time and independent phases can change offline. The cut preserves world
coordinates and can contain partial geometry outside the selected area.
An ordinary PN01 renderer cannot identify missing pages. Ask the book for
another region before panning beyond this rectangle. A new cut can have
a different media identity. The native CLI consumes the pair directly
with `phasepaint-render water.pn --request water.pr`. The [standalone Linux reader](../native/USING.md#read-a-panorama-region)
also reads PI01 directly. The [standalone Python reader](../independent/regions.py) accepts the same regional arguments.

### Regional reads and limits

The planner includes a shape's entire translation path. For reflected
rows at or below line L it also includes pre-mirror sources at
`2L - 1 - y` within a horizontal margin of ceil(1.5 × amplitude).
Overlay shapes have no reflected pass. The reader restores paint order
and runs normal PN01 validation and playback preflight on the cut.

The file ceiling is 8 MiB. The directory can expand to 3 MiB. Opening
checks directory size and each region checks its full page selection
against `maxReadBytes` and `maxDecodedBytes` separately, even on a cache
hit. Defaults are 8 MiB each. These limits count section bytes. JSON
objects, temporary copies and the renderer add memory. The compressed
page cache defaults to 1 MiB and accepts zero. Use `clear()` between
loads to release cached pages. Only one load per reader may be in flight.
Pass ordinary SDK scene limits as the second argument to `region`.

In a local Chromium HTTP run the reflection-only view above took 6,270
directory and header bytes plus 19,521 payload bytes. Nine contiguous
payload reads covered 23 of 192 pages. Reopening the same region offline
required zero reads. The complete PI01 occupied 166,927 bytes versus
130,530 for PP01. The regional read saved about 80% of the PP01 body
for that view, but a full overview cost about 28% more. These are body
bytes excluding headers and runtime. Request latency was not measured.

Run `node sdk/panorama/regions.test.mjs` for 18 cameras, extreme ripple
reach, invalid input and recovery. Run `node sdk/check-regions.mjs`
after building the native reader for HTTP, offline Chromium, native and
Python comparisons. Set PP_COLLECTION_LINUX and PP_COLLECTION_ARM to the
standalone executables to include x86-64 and QEMU ARM64.

### PI01 directory and pages

The 16-byte header starts with ASCII PI01 and three little-endian u32s
giving stored directory length, decoded directory length and CRC32 of
the stored directory. Directory and pages each use raw UTF-8 compact
JSON or gzip when smaller. Producers use JSON.stringify with integer
values. The directory is the triple `[base,groups,pages]`.

- Base is the nine-element PN01 array with both group lists empty.
- Groups in original order contain `[side,clock,offset,path]`. Side 6
  precedes reflection and 8 follows it.
- Each page descriptor is `[side,left,top,right,bottom,stored,decoded,crc]`.
  Its box encloses every shape on the page over the full group path.
  Stored bytes follow the directory in page order with no gaps. Each CRC
  covers stored bytes. At most 4,096 pages of up to 512 KiB decoded each
  are allowed, with at most 8 MiB decoded across pages.
- A page contains 1–256 triples `[groupIndex,paintOrdinal,shape]`.
  Both indices start at zero. The ordinal is unique across both passes.
  Restore the original group order and sort by ordinal inside each group.

The reader checks the bounds of fetched pages. The issuer is responsible
for the completeness of the index. CRCs detect accidental damage and
cannot prove an unfetched page was indexed correctly.

#### Recovering the exact PN01 bytes

Limit the file to 8 MiB and the decoded directory to 3 MiB. Stored
lengths are positive and cannot exceed their decoded lengths. Verify
the directory CRC before expansion and each selected page CRC before
use. CRC32 uses the same convention as PR01. Require exact decoded
lengths, compact JSON with no whitespace outside strings and no trailing
file data. Validate the base and up to 2,048 group headers using PN01
rules even when a group contributes no shapes.

For a valid PN01 crop (x,y,w,h), take pages satisfying all four strict
inequalities right > x, left < x+w, bottom > y and top < y+h. Additionally,
if the mirror has line L and amplitude A and y+h > L, include side 6 pages
intersecting the reflected rectangle by the same test. Its vertical
interval runs from 2L−y−h to 2L−max(L,y), and its horizontal interval
extends the original by ceil(3A/2) on each side. Include each page once.
Count the header, stored directory and selected stored pages against
the caller's read budget before fetching any page.

Require box coordinates in [−8000000,8000000] with left ≤ right and
top ≤ bottom. Recompute each selected box as the union of the exact
coordinate extrema of each shape plus the corresponding extrema of its
group translation path. A clock of −1 uses only the first translation.
Check group membership and side, and reject duplicate ordinals or
values outside 0…19999 among selected rows. Keep every shape on selected
pages. Omit empty groups and remove the side field when inserting groups
into base[6] and base[8]. Preserve world coordinates. Validate the result
as PN01. Prefix the compact UTF-8 JSON with ASCII PN01. PR01 binds to
these exact bytes. For a regional replay also require its crop to equal
the rectangle used for selection.

### Carry a covered view between hosts

For offline sharing use the portable option. The mounted element uses it
automatically. Keep both files together.

```js
const {media,record} = await book.region(request, {}, {portable:true})
const scene = await openEdition(media)
const saved = scene.restore(record)
const renderer = await scene.createRenderer()
const pixels = renderer.draw(saved)
```

Here media is PP01 containing PV01. The request names this exact package.
Time, holds, output dimensions and any contained subview remain editable.
Use `scene.info.coverage` for the allowed rectangle. Obtain a fresh cut
from the index to move beyond it. The original low-level region call
still produces a bare PN01 for applications managing coverage separately.

#### PV01 wire contract

PV01 is a single restricted panorama. Bytes 0–3 are ASCII PV01, followed
by four little-endian unsigned 32-bit integers x, y, width, height. From
offset 20 to the end is one complete PN01 program up to 3 MiB. No nesting.
The rectangle has positive extent and lies inside the declared world.
World coordinates, including off-camera dependencies, remain unchanged.
A request is admissible only if its entire world rectangle lies within
the coverage rectangle. Require containment before planning, drawing or
calculating visible change. Output resolution does not affect containment.
Full-world dimensions remain available for global navigation.

Raw PV01 can travel in a PP01 DATA section with the underlying PN01
metadata. Use PP01 to detect accidental corruption of the coverage and
payload. PR01 always binds to the outermost file, so a request for a
package cannot be used with its extracted DATA bytes. As with PI01 the
issuer is responsible for completeness inside the advertised rectangle.

### Serve regions as static files

When an origin serves whole files, copy the built `fjord-pages/` directory
alongside the SDK modules. Use an immutable or versioned folder so every
file in a visit comes from the same build. The host chooses the location.

```js
import {openStaticRegions} from './panorama/regions.mjs'

const book = await openStaticRegions(name => fetch('./fjord-pages/' + name))
const cut = await book.region({
  viewport: {x: 23920, y: 18360, width: 10240, height: 5600},
  outputWidth: 256, outputHeight: 140
})
```

The same `media`, `record` and cache rules apply. To build a different
directory, `await splitRegions(piBytes)` returns a Map of filenames to
bytes. The first four bytes of index.bin are the original PI01 length
as a little-endian u32. The original header and stored directory follow.
Each page file is named with the decimal offset of its first byte in the
original file followed by .bin. Serve these bytes as opaque binary data.
The reader checks the actual response length and section checksum.

Local Chromium requested 24 whole files (25,795 body bytes) for the
water view, compared with 11 partial requests (25,791 bytes). A repeat
visit with the same reader needed zero requests in either mode.
This measures response bodies on a loopback server. A full overview
or a high-latency connection may favour the single PP01 download.

### Move a mounted painting between regions

Use the built web component on a visible element. Give an empty
`phase-paint` a CSS height before requesting its first view. On a
painting already showing a frame, moving the camera keeps that frame
and its controls available while the new region loads.

```js
import './element.mjs'
import {openStaticRegions} from './panorama/regions.mjs'

const card = document.querySelector('phase-paint')
const book = await openStaticRegions(
  (name, signal) => fetch('./fjord-groups/' + name, {signal})
)
await card.selectRegion(book, {
  viewport: {x: 23920, y: 18360, width: 10240, height: 5600},
  sample: 17n, outputWidth: 256, outputHeight: 140
})
```

Await the returned sample before calling `card.saveView()` for this
region. It is bound to the assembled PN01 cut. Keep that cut with
the saved record, or reproduce it from the identical index and rectangle.
Use an explicit sample and holds for each destination. A selection does
not infer the time the previous painting would have reached during loading.

New selections supersede unfinished ones. The old promise rejects with
AbortError. To cancel directly, pass `{signal}` as the third argument.
Pass the reader's signal to fetch so obsolete transfers can stop promptly.
The reader limits simultaneous calls even if a provider ignores cancellation.
The mounted element commits only after the new frame renders successfully.
Failures leave the current frame and its saved view available. A book
supports one active region selection. Give independent viewers separate
readers. Direct calls to `book.region(request, limits, {signal})` use the
same cancellation checks.

### Group neighbouring static pages

The SDK build includes two alternative folders. Deploy only the desired
one. The single-page layout still works unchanged. To choose another
group size, use `splitRegions(bytes, {groupPages: 6})`. For 2–64 pages
per file the static index starts with ASCII PG01 and a little-endian u32
page count, followed by the original static index. Take consecutive pages
in directory order up to the specified count or 512 KiB, whichever comes
first. File names use the first page offset. No renderer changes are needed.

Static readers default to four simultaneous transfers. Range and local
readers default to one. The `concurrency` option allows 1–8. Each region
checks the selected page bytes and the actual grouped transfer against
`maxReadBytes` before fetching payloads. Extra neighbours count towards
the compressed cache limit. The reader verifies their checksums but only
expands selected pages. Failed loads do not promote new files to the cache.

Run `node sdk/check-region-navigation.mjs` to time a local Chromium visit
and exercise failure, retry, delayed responses, input cancellation and an
offline return. These two runs per layout reversed order and used a
40 ms server delay per file, four concurrent reads and no bandwidth cap.
Timing starts before opening the directory and ends when the element
submits the selected frame. Modules were already loaded.

| Layout | HTTP requests | Body bytes | Time to submission |
| --- | ---: | ---: | ---: |
| fjord-pages | 24 | 25,795 | 301–326 ms |
| fjord-groups | 9 | 44,933 | 136–138 ms |

The grouped layout spent 19,138 additional bytes to reduce waits on this
camera. Other viewports, link speeds and caches can favour different group
sizes. Set PP_DELAY_MS to change the delay. These timings exclude display
scanout and do not describe a deployed CDN.

### Navigate an offline collection

Choose several cameras in **one** PI01 world. A reader can move among
their covered rectangles without returning to the origin. A regular
collection of unrelated paintings never switches automatically.

```js
import {prepareRegionCollection} from './element.mjs'
import {openStaticRegions} from './panorama/regions.mjs'

const source = await openStaticRegions(name => fetch('./fjord-groups/' + name))
const views = [
  {key:'town',request:{viewport:{x:44400,y:8880,width:20640,height:8640},outputWidth:256,outputHeight:140}},
  {key:'water',request:{viewport:{x:23920,y:18360,width:10240,height:5600},outputWidth:256,outputHeight:140}}
]
const book = await prepareRegionCollection(source,views,{maxBytes:2000000})
source.clear()
const card = document.querySelector('phase-paint[portable]')
const key = await card.selectCovered(book,{
  viewport:{x:24120,y:18600,width:3100,height:1600},
  sample:617n,phases:{boat:[1,2]},outputWidth:256,outputHeight:140
})
```

Use a visible mounted element. To carry its time, output size and holds
into the next view, spread `card.inspectView().request` and replace its
viewport. The method returns the selected key. The current member wins
when it covers the entire request. Otherwise the smallest complete PP01
wins, with ties in author order. Inspect `book.cuts` for keys, coverage
and sizes. If several rectangles together cover the camera, the reader
assembles a fresh cut and returns `null` in place of a single key. Even
one missing world pixel rejects with `PP_NO_COVERAGE`. The frame and play state
survive. An ordinary `card.selectFrom(book,key)` returns to the authored
starting view. Close with `book.close()` after the last selection.

The preparation budget charges the shared archive and the encoded sizes
of the starting cameras. It excludes the source cache, transient assembly,
JS objects and the active renderer. Discard the source reader after
preparation. `book.archive()` returns a copy of the shared PS01 bytes.
`await book.resolve(request)` exports a portable PP01 and its PR01 as
`media` and `record` without mounting an element. It uses the smallest
covering member or the exact requested rectangle for a combined view.

#### Single HTML file and native directory

Save the views array above as JSON with quoted keys. Use integer samples
within the JSON safe integer range or omit them. Later PR01 requests can
use the full unsigned 64-bit range.

```sh
node sdk/offline.mjs --regions fjord.pi views.json book.html shelf
python3 -B sdk/independent/collection.py shelf shelf/start.json --region 24120 18600 3100 1600 --save > moved.json
sdk/native/out/mole --collection shelf moved.json > detail.rgba
```

The optional directory contains ordinary member files, starting positions
and a regions.json index. Supply a positions file saved by the HTML
reader in place of start.json to continue from its active sample and
clock holds. The Python tool also supports `--native sdk/native/out/mole`
for drawing. The native executable alone plays the resolved positions.
The host supplies the single-source directory. The index is a routing
hint, and the reader checks the selected member's digest and coverage.

The `--regions` HTML reader searches for one covering member when a camera move leaves the current cut.
It stores each regional package compressed when smaller and verifies
the expanded PP01 bytes before use. This leaves position files compatible
with the directory. An overview shows the current cut. Moving to a gap
keeps the active painting available.

Run `node sdk/check-region-collection.mjs` after building the native SDK.
The three test cuts occupied 243,257 bytes as PP01 and 85,536 bytes in
the HTML before base64, excluding the reader and PR01 files. The fixture
checks offline switching, preserving a held reflection, missing coverage,
a damaged member, a misleading index and a browser-to-native round trip.

### Shared page archives

Use a shared archive to pan across adjoining views or preserve a subset
of a larger panorama. The same views.json supplies the rectangles in
author order. The archive stores geometry, original clocks and coverage.
Starting poses, camera names and output sizes belong to the host. Use
`--regions` above for a shelf of individually named starting positions.

```sh
node sdk/offline.mjs --archive fjord.pi views.json selected.ps
node sdk/offline.mjs reader.html selected.ps
sdk/native/out/mole --region selected.ps 23920 18360 10240 5600 --covered > water.pv
```

Open reader.html disconnected. It starts at the first drawable rectangle.
Use the menu, camera fields, arrow keys and zoom controls. The picture
can cross any fully covered seam. Save painting downloads the archive.
Save view downloads a PR01 for the **exact PN01** reconstructed at that
camera. Reopen it with Saved view, or supply the same rectangle and
record to either reader. These examples assume the water camera above.

```sh
sdk/native/out/mole --region selected.ps 23920 18360 10240 5600 --request water.pr > water.rgba
python3 -B sdk/independent/regions.py --region selected.ps 23920 18360 10240 5600 --request water.pr > independent.rgba
cmp water.rgba independent.rgba
```

Programmatic hosts call `await source.archive(rectangles,{signal,maxBytes})`
on an open PI01 or PS01 reader. Pass the result to `openRegions` with
the same read interface used for PI01. `reader.coverage` lists the saved
rectangles. The original source may use grouped static files. Only the
selected pages enter the archive. Assembly checks page integrity and
validates geometry on use. A corrupt page outside the camera can remain
unread. Coverage describes the whole world rectangle regardless of the
destination grid or the current clock settings.

#### PS01 wire contract

All fields after the ASCII tag are little-endian unsigned 32-bit integers.

| Offset | Value |
| --- | --- |
| 0 | PS01 |
| 4 | N, 1 through 128 |
| 8 | Original PI01 byte length, at most 8 MiB |
| 12 | CRC32 of the next 16N bytes |
| 16 | N rectangles of x, y, width, height, each nonempty and inside the world |
| 16 + 16N | Original PI01 header and stored directory |
| After directory | Selected stored pages once each in original directory order |

Check the logical PI01 length against **all** page descriptors. For each
descriptor retain its page if the PI01 direct or reflected intersection
test passes for any rectangle. Compute physical offsets from only these
pages, with no gaps or trailing data. The physical limit is the logical
limit plus 2,064 bytes. The table, both headers, directory and requested
stored pages count towards the native and Python read budgets.

Admit a camera only when every point in its half-open rectangle lies in
the union. Split at rectangle endpoints and check continuous coverage
on each strip. The native Blood kernel sweeps y, and the standalone
Python reader sweeps x. Reassemble the camera from the original page
descriptors exactly as for PI01. Never draw individual crops over one
another. This preserves translucent ordering and off-camera reflection
sources, even with independent clock holds.

The water seam fixture stored 25,839 bytes including two coverage
rectangles. Its original 23 pages and directory cost 25,791 bytes.
The four-rectangle variant adds 80 bytes of header and coverage. Tests
compare full scene pixels and reconstructed bytes, including held clocks,
the maximum sample, a one-pixel hole and a one-byte budget shortfall.
`sdk/native/check-region.c` also compares Blood with bit occupancy for
all 1,679,616 ordered rectangle triples and camera choices on a 3×3 grid.

### Plan an offline selection

Build a self-contained authoring page from any PI01 index or PS01 archive.
For example, from the repository root with a fresh output directory:

```sh
work=$(mktemp -d)
node --input-type=module -e 'import {build} from "./sdk/build.mjs";await build(process.argv[1])' "$work"
node sdk/offline.mjs "$work/plan.html" "$work/fjord.pi"
```

Open plan.html locally and expand **Plan offline coverage**. A full PI01
starts with no saved shots. A PS01 starts with its existing rectangles
and allows selections only inside their union. The map shows a still
when the full world is available. You can also use camera coordinates
for exact edges.

1. Drag on the map or frame the camera in the player. Choose **Add shot**.
2. Frame a second shot. The cost line shows the change in archive bytes
   before adding it. The limit applies to the PS01 file including headers.
3. Frame the area a reader should be able to visit. **Inspect first gap**
   moves the camera to the first uncovered rectangle. **Cover gaps** adds
   only the missing portions of the current view. At most 128 rectangles
   fit. Use **Simplify** to combine aligned neighbours and remove redundant
   shots, or replace a selection with a larger shot. Simplifying preserves
   the union but can change the menu and starting camera. Undo and redo
   retain the last 128 edits while the page is open.
4. Choose **Export selection**. The resulting selection.ps works with
   the offline, native and Python commands above. **Save painting**
   retains the original input unchanged. The archive stores coverage
   across time. Save a separate PR01 for a specific sample and holds.

#### Directory-only planning

```js
const report = reader.planArchive(rectangles)
const data = await reader.archive(rectangles, {maxBytes:report.bytes})
```

The planner makes no page requests. The writer uses the same selection
and charges each stored page once. Estimates assume a valid, unchanged
source. Validation during retrieval or playback can still fail.

| Field | Meaning |
| --- | --- |
| bytes, headerBytes | Exact PS01 total and bytes before the first stored page |
| pages, expanded | Unique page count and sum of their decoded lengths |
| sharedBytes | Stored bytes used by at least two rectangles, counted once |
| reflectionBytes | Stored bytes needed only via reflection across the chosen shots |
| transferBytes | Current uncached file payload including unused grouped neighbours |
| withinReadBudget | Whether that transfer fits the configured page read allowance |
| costs[i].addedBytes | Entry overhead and pages first needed at this position |
| costs[i].exclusiveBytes | Entry overhead and pages needed by this rectangle alone |
| costs[i].pages, costs[i].reflectionBytes | Per-shot page count and reflection-only stored bytes |

Shared and reflection-only counts can overlap. The header includes each
16-byte rectangle entry. Removing the final shot discards the whole
archive. Transfer estimates exclude the already opened directory and
protocol overhead. They can change with cache state. Expanded lengths
do not estimate process memory or rendering cost.

Run `node sdk/check-coverage-desk.mjs` after building the native reader.
The fixture repairs a one-column, 5,600-pixel gap, blocks an export one
byte over budget and matches the predicted 25,855-byte output. Combining
three abutting rectangles into one removes 32 bytes. The test reopens
the exported archive, checks the camera against native and Python output,
and checks layout at a 390-pixel browser width.

### Send a standalone reader

Open a PI01 or PS01 planner and choose **Plan offline coverage**. Frame the
opening view, set the sample and hold any clocks. Use **Cover gaps** if the
camera crosses unsaved ground. **Save offline HTML** pauses playback and
writes one file containing the selected PS01, its PR01 opening view and a
fixed reader. The recipient can play, seek, change clocks and move within
coverage offline. Save painting and Save view recover the two binary inputs
for other hosts. The file omits the planner and unselected pages. Selected
pages can contain objects outside the view, including reflection sources.

With the same SDK sources, the command line produces identical HTML from
those two files.

```sh
node sdk/offline.mjs selection.html selection.ps view.pr
```

The archive and HTML each have a separate byte ceiling. The HTML forecast
counts UTF-8 player bytes plus each binary length rounded up to groups of
three and expanded to four base64 characters per group. The browser checks
the actual Blob length before download. This measures file size only.

The standalone reader includes a gzip bundle of the fixed panorama
modules and their entry point. The archive and saved view are separate
data blocks. The reader accepts the reconstructed PN01 pages and saved
views. Use the general offline player to switch to an unrelated painting.
The browser needs gzip streams and import maps. The exported reader
requires no Wasm. The full planner retains the other playback profiles.

| Same three-shot export | General player (7dbdde7) | Panorama player |
| --- | ---: | ---: |
| Fixed HTML and runtime | 334,628 B | 57,658 B |
| Archive | 25,855 B | 25,855 B |
| Saved view | 104 B | 104 B |
| Base64 overhead for media | 8,657 B | 8,657 B |
| Complete HTML | 369,244 B | 92,274 B |

Run `FIREFOX=firefox node sdk/check-coverage-desk.mjs` to include stock
Firefox via WebDriver BiDi. The test checks a 64 KiB fixed player budget.
Chromium with networking and Wasm disabled recovered both binary inputs
byte for byte. Firefox 162.0.2 opened the same local file with no HTTP
requests observed, followed by a loopback control that verified the
observer. Both recovered sample 2⁶⁴ − 1 with boat held at 1/2, then sought
to zero and played. Opening pixels matched the native build, packaged
Linux x86-64, emulated Linux ARM64 and Python. Chromium also recovered
from a damaged opening record with a visible warning and opened the
first readable region. Physical ARM devices and mobile power remain open.
