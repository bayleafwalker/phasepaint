# The Cobalt Hour · synchronized 4K playback

Build [the fire](../../studio/ember/) or [the forest](../../studio/trail/) to obtain the nine uncompressed programs and the static site. The host uses a fixed 3 × 3 grid, row major from top left. All plates must be 1280 × 720, 60 samples per second. No changes to the underlying format or the 1720-pixel span stride are needed.

For a moving version that opens before UHD finishes downloading, build the [progressive static player](PROGRESSIVE.md). It supports automatic promotion, manual detail and retry.

Run from the repository root with the print directory in D.

```sh
sdk/tiles/build.sh
sdk/tiles/render "$D" 0 1 > /tmp/first.rgba
node sdk/tiles/check.mjs "$D"
python3 -m http.server 8080 --bind 127.0.0.1 --directory "$D/site"
```

The native tool takes a directory, starting sample and frame count. It accepts 1–28,800 frames per invocation within the unsigned 64-bit sample range. It opens 0.lfb through 8.lfb before writing any pixels. The output is top-down RGBA8 at 3840 × 2160.

The web edition opens 0.pp through 8.pp, then renders at display opportunities using elapsed time. It can skip samples under load. Hidden and offscreen canvases pause. A reduced-motion preference opens on a still. Dragging the slider pauses and seeks. All tiles share one requested sample per draw. Rendering an animated tile still evaluates the full native plate even when presentation updates only part of it.

The Playwright check needs Chromium (CHROME) and Node 24. It disconnects after loading, compares five complete browser canvas reads with native draws, checks exact loop closure, then exercises playback. Its three-second sample count measures changes observed by the page. Display presentation and sustained 60 fps require separate hardware measurements.

## Background and motion

The forest uses an optional opaque 3840 × 2160 ground. Blood copies the corresponding rectangle before drawing ordered spans. Every RGB value remains available to artists. The native renderer snapshots the strided input to `pp_set_ground` and accepts NULL to restore the usual solid fill. The JS layers profile accepts tightly packed RGBA8 in `open(bytes,{life,ground})`. Neither changes the LFB1 wire format. The 3,600-pose walk requires the widened decoder.

Repack both the native directory and the site with `pack.mjs` when upgrading. Each needs the same 128-byte `edition.pt` in little-endian uint32 words. The first four words are ASCII PT01, a ground flag (0 or 1), the CRC32 of ground.rgba and that of ground.png (both zero when absent). Nine row-major triples give the decoded LFB1 byte count, LFB1 CRC32 and PP01 CRC32. The final CRC32 covers bytes 0–123. CRCs catch accidental mixing. They do not authenticate the publisher. Both readers preflight up to 32 MiB per program and 192 MiB total decoded program and ground data. Frame buffers, copies, runtime memory and temporary allocations are additional.

## Fullscreen

Wide screens fill from live pixels. The forest crops around the path and the hearth keeps the base of the fire in view. Click the fullscreen canvas or press F to switch to a complete frame on black. Narrow screens default to the full picture. The poster never supplies a frozen extension of the picture. Run `node sdk/tiles/check-wide.mjs 8174 8175` with the two static site directories served on those loopback ports. The check compares both 440-pixel margins before and after a seek at 3440 × 1440, then paints a solid control to distinguish a genuinely still part of the picture from a margin outside the canvas.

## Budget several open prints

A PT01 header reports decoded asset sizes. The player also reserves
working space before requesting the ground, decoder or first tile.
Use one pool for the viewers sharing a host. Each open needs its own
3840 × 2160 canvas, with the `data-ground` attribute for the forest.
The imports below resolve in the built site.

```js
import {memoryPool,openTiles,bytes} from './edition.mjs'
import {get} from './host.mjs'
import {open} from './core.mjs'
const pool=memoryPool(1024**3)
const wire=await get('edition.pt',undefined,bytes)
const view=await openTiles(wire,{canvas,pool,get,open})
try {
  console.log(view.cost,pool.stats)
  // Draw using view.tiles in order, as in watch.mjs.
} finally {
  view.close()
}
```

The default shared pool allows 1 GiB per loaded module instance. Each
open reserves its peak synchronously. An over-budget request fails before
starting asset downloads. Once all nine renderers exist, the view releases
its temporary allowance so another request can retry. Supply an AbortSignal
as `signal` to cancel. A failed open closes already-created renderers.
Close successful views when retiring their canvas and borrowed images.
The host owns the canvas and any copies it retained. Different tabs,
workers and separately loaded copies of the SDK need their own coordination.

`memoryPlan(wire, 'native')` estimates the command-line reader's bytes.
Set `PP_TILE_BUDGET` to the available byte count to enforce that estimate
before loading a print. This applies per process. A supervisor can hold a
`pool.reserve(wire, 'native')` reservation until each child exits. Keep
the entire peak charged if the supervisor cannot observe when opening
finishes.

### What gets charged

* Both readers count the decoded programs, retained ground and two UHD
  RGBA frames. One frame covers the nine renderer outputs, the other the
  presentation target. ImageData borrows the tile arrays.
* The native estimate adds 4 KiB per scene and renderer header pair and
  the largest temporary LFB input. The reader opens tiles sequentially.
* The browser estimate adds the inspection copy of the programs, pose
  boxes bounded by 64 × 4,096 × 8 bytes per tile, up to 1 MiB of Wasm
  source per decoder and actual page rounding for the bundled Blood
  layout. The `linear` subtotal belongs to `decoder`. Each Wasm instance
  starts with 17 pages, then grows separately for the program with its
  tables and the scratch frame with optional ground.
* Opening scratch includes the shared Wasm source and the larger of the
  ground and tile pipelines. The model allows three simultaneous copies
  at the respective 32 MiB PNG and 36 MiB PP01 input limits, an extra
  tile decode buffer and ground readback where applicable. These are
  conservative reservations for the bundled loader and decoder. They
  do not bound OS RSS, delayed garbage collection, browser codec internals,
  JIT code, heap overhead, GPU or compositor allocations, or custom loaders.

### Local observations

Rebuild the site modules and tile reader for the print before checking.
Run `node --test sdk/tiles/edition.test.mjs` and
`node sdk/tiles/check-memory.mjs "$D"`. The latter checks native admission
at the exact limit and one byte short, forces overlapping browser opens
against a shared budget, then opens both successfully in sequence. It reads
the nine actual Wasm memory lengths for each open and verifies cleanup.

| Print (edition.pt SHA-256 prefix) | Browser resident estimate B | Browser opening estimate B | Observed linear B | Native opening estimate B | Native peak RSS KiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| The Cobalt Hour (6be007639c57) | 354045464 | 488093464 | 116785152 | 158897572 | 145156 |
| After the Rain (9f26a8063211) | 455439136 | 601811616 | 160563200 | 211476752 | 190908 |

Linear memory matched the calculation on each of two open copies per
print in local Chromium with life.wasm digest prefix 1b54b323d87f.
Native peak RSS is one Linux observation per print, using a fresh
Python parent and `resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss`
after rendering sample zero to /dev/null. The [gallery measurements](GALLERY.md) cover browser processes,
including repeated opens and cancellation. Physical display memory remains
unmeasured.

### Reading editions for inline playback

`python3 sdk/tiles/reading.py "$print" "$out"` converts a trusted local UHD print into nine gzip-compressed LFD1 files and, when needed, a sampled RGB PNG. The reader uses a 960 × 540 canvas and nine 320 × 180 programs. It can evaluate all 3,600 poses. At 30 draws per second the note requests even samples, stops when out of view and requires an explicit play action with reduced motion or data saving. The full print remains accessible through the linked image.

The compiler samples the source pixel at (4x+2, 4y+2) in both the retained ground and every layer. It preserves empty poses, event records and original clock order. Sampling can omit details narrower than four pixels. The two inline editions take 2,439,350 and 2,384,259 bytes respectively for rain and fire, excluding posters and the shared runtime. The site checks full-frame pixel digests against native UHD samples 3598 and 0, on either side of the loop. Each edition keeps the source credit and licence of its corresponding painting.

Use the [local device route](DEVICE.md) to record cold starts, slow scrolling, tab suspension and return traffic for both reading editions.

## Retained surfaces

For an immutable LFB1 program, use native `pp_patch` or Wasm `openProgram(wasm, data, ground, {patches:true})` and `patch(sample, optionalRatios)`. Keep one renderer per view. Read its borrowed RGBA surface before drawing again. Copy only marked cells to a retained destination. Each row has ceil(width / 8) unsigned 32-bit entries. Clip the last cells at the picture edges. The first call refreshes everything. Call `invalidate()` on Wasm after losing the destination, or copy the complete returned surface. Native callers can likewise copy the complete surface. A full draw invalidates patch history.

Blood marks old and new spans, restores the old ink from the ground and replays the ordered stack. This protects overlapping layers, including stationary ink that becomes visible again. Cells bound copying. The stack still costs work on any pose change. Keep the opt-in path separate from the deployed Canvas player.

Run from the root with D pointing to a print containing edition.pt, its nine LFB files and ground.rgba where applicable.

```sh
sh sdk/native/check.sh
clang -std=c11 -O3 -Wall -Wextra -Werror sdk/tiles/patch-check.c sdk/native/out/libphasepaint.a -pthread -o /tmp/pp-damage
/tmp/pp-damage "$D"
node sdk/tiles/patch-check.mjs "$D"
node --test experiments/living/lifeblood/patch.test.mjs
```

One local native run compared every pixel after copying only adjacent marked cells in each row, and separately checked the whole surface and event bits. Both prints matched all 3,600 transitions including the seam. The Wasm check matched 120 pairs per print across nine plates. The rectangle baseline comes from the [published full-minute count](https://kotona.app/notes/where-the-raindrop-lands/).

| Print | Rectangle area | Cell area | Strips/frame | Full CPU ms | Patch CPU ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| After the Rain | 98.84% | 9.83% | 8,537 | 1.388 | 0.931 |
| The Cobalt Hour | 31.26% | 11.69% | 861 | 5.356 | 5.399 |

CPU time sums nine independent tiles including output copies and the initial draw. Comparisons are outside the timer. The fire shows no timing win. Thousands of separate Canvas uploads may overwhelm the copy savings. Measure a bounded batch or a single shared texture before choosing a browser strategy. Neither these timings nor the marked area measure display bandwidth or battery use.

### Canvas submission

Run `node sdk/tiles/check-present.mjs "$D"` with CHROME set. One headless Chromium run used CPU-friendly OffscreenCanvas with readback requested, nine plates, a warm-up at 3599 and samples 0–47. Order rotates. Times include planning and putImageData, exclude Blood evaluation and readback. Full pixel comparisons run on warm-up, the first three frames and every eighth frame. See `node --test sdk/tiles/present.test.mjs` for exhaustive clipped 3 × 3 masks.

| Mean submission ms per UHD frame | Whole tiles | Cell bounds | Up to eight bands | Cost-aware bands | Individual strips |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rain | 0.650 | 0.715 | 0.708 | 0.654 | 2.465 |
| Fire | 0.638 | 0.385 | 0.281 | 0.329 | 0.644 |

Rain strips cover just 9.73% but average 8,223 calls. Prefer whole submissions for scattered rain on this path. Fire bands cover 21.86% with 45 calls. The cost-aware column charges 32,768 pixels per extra call as an illustrative setting. Compare repeated runs on the target display before choosing a default. These short software measurements do not establish end-to-end throughput or the cost on an accelerated onscreen canvas.

### Packed WebGL2 updates

Open the layered player with `patches:'batch'` and pass each
`renderer.patch(request)` to `scatter(canvas,w,h).upload(x,y,batch)`.
Create the destination once per grid. It owns the opaque, preserved WebGL2
canvas and expects tiles aligned to their original width and height. Consume
each borrowed result before the next request. If the destination is lost,
recreate it and call `invalidate()` on every renderer before the next frame.
The Waymarks editor demonstrates a Canvas fallback with the same live controls.

Blood still resolves layers and opacity. For sparse updates it copies changed
8 × 8 cells in row order. Each record contains two little-endian 16-bit
coordinates followed by 64 RGBA pixels. Sixteen records form one 1,040-word
texture row. Only the leading rounded rows of the borrowed output are valid.
An empty packet skips the upload. A reset or overflow uses the full tile.
The 1,280 × 720 plate allows 221 rows or 3,536 cells. The batch memory plan
charges staging before opening the edition. GPU driver allocations and the
extra visible canvas are outside that CPU reservation. The packets are transient
and do not change the stored painting.

~~~sh
node sdk/tiles/check-scatter.mjs "$D" --hardware
node sdk/tiles/check-scatter.mjs "$D"
node --test experiments/living/lifeblood/patch.test.mjs sdk/tiles/edition.test.mjs
~~~

One local run of Chromium 159 on an RTX 3090 via ANGLE Vulkan, with concurrent
video research. The table gives means per 4K frame over four alternating
24-frame runs per path. Blood evaluation, staging, upload and drawing are
included. Each block ends with a one-pixel synchronous read. Full CPU pixel
comparisons run outside the timer at block ends and on additional seeks.
These are API payloads and wall times. They do not measure actual bus traffic,
display cadence or energy.

| Painting | WebGL2 submission | MB | Calls | Submit ms | Including sync ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Rain | Full | 33.18 | 9 | 23.00 | 24.51 |
| Rain | Packed | 3.27 | 9 | 4.36 | 4.59 |
| Fire | Full | 33.18 | 9 | 30.83 | 32.30 |
| Fire | Packed | 8.03 | 8.35 | 15.97 | 16.22 |

The software control reversed the outcome. SwiftShader took 53.62 ms full
and 83.60 ms packed for rain, 61.57 and 73.58 ms for fire, including sync
over four six-frame runs. Keep Canvas available. Compare the same edits on
integrated graphics and measure power before automatic backend selection.

### Resident span rendering

`resident(canvas,tiles,{limit,avoidSoftware})` uploads the immutable verified
programs as vertex buffers. Call `draw(request)` on its return value, and
`close()` when finished. Recreate it after context loss. The host owns the
WebGL2 context exclusively. The full grid must fit the backing canvas.
The default 192 MiB limit counts program buffers, ground textures and a
shared quad. CPU storage, temporary copies, driver overhead and framebuffers
need separate allowance. Waymarks enables the optional check for known
software or unidentified graphics before uploading any geometry.

The SDK's `renderer.spanSource()` exposes a copy of the validated program,
ground revisions and selected commands. Blood chooses the same ordered
poses as the reference draw. Each triplet is a word offset to the first
run, number of runs and opaque ink. Adjacent words of a run give start
and exclusive end with the original 1,720 pixel pitch. Each instance draws
one horizontal rectangle. The ground or solid background comes first.
Equal triplets and background with no ground edit leave that tile untouched.
A single ground edit sends its rectangle. If an intervening edit was missed,
the complete tile ground is sent. No pixel uploads are needed on ordinary
playback. Command and uniform traffic still scales with active layers.

~~~sh
node sdk/tiles/check-scatter.mjs "$D" --resident --hardware
node sdk/tiles/check-scatter.mjs "$D" --resident --hardware --sync-each
node sdk/tiles/check-scatter.mjs "$D" --resident --guard
~~~

Local Chromium 159, ANGLE Vulkan, RTX 3090. Four alternating blocks of 24
samples per mode, with the same requests and concurrent video work. Each
number is mean wall time per 4K frame including the indicated readback.
The block test reads one pixel after 24 draws. The second test also reads
one pixel after each draw. Full-frame byte comparisons against Blood
run outside the timer at block ends and on seek and edit witnesses.

| Scene | Geometry and ground MB | Path | Block sync ms | Every frame sync ms |
| --- | ---: | --- | ---: | ---: |
| Rain | 116.69 | Resident | 0.26 | 0.53 |
| Rain | — | Packed | 4.73 | 6.64 |
| Fire | 72.75 | Resident | 0.59 | 0.92 |
| Fire | — | Packed | 16.23 | 18.16 |

The cost moved to startup, device memory and many small draw calls
(214 and 205 active layers on average across nine tiles). A software
control on SwiftShader with six-frame blocks took 262 ms for rain and
2,069 ms for fire in resident mode, despite submission times below
0.25 ms. Packed delivery in the same software control took 78 and 69 ms.
Keep this path opt-in. Test static layer caching, integrated graphics,
memory pressure and actual presentation and power on physical hosts.

### Compact resident geometry

Add `?gpu=resident` to the local player URL. The small moving edition
still opens in Canvas. On the UHD upgrade the player loads the optional
renderer and selects compact vertices and an indexed base. A missing
module, unavailable WebGL2 or unrecognized renderer leaves Canvas active.
A recognized software renderer also stays on Canvas. A lost context
reveals a CPU draw at the current sample. Recovery rebuilds GPU resources
from local data. Fullscreen follows the visible canvas.

Blood packs each run into one unsigned word. Bits 0–10 hold x, 11–20 hold
y and 21–31 hold length. All values fit the existing 1,720 × 720 profile.
A layer-specific offset converts each selected run address to a byte
address in the device buffer. These vertices stay local to the renderer.
The existing media files are unchanged.

For ungrounded programs, `indexedBase:true` replaces the leading sequence
of clock-independent layers with an R8 texture. A zero selects the
background. Entries 1 through 64 select the last opaque ink to cover that
pixel. A palette change only needs new ink values. Baking ends at the
first clocked layer, even if a later static object could cover it. The
renderer keeps those foreground strokes in their original order.
Editable ground images use the existing RGBA texture. `compact:true`
packs the remaining spans. Either option may be used separately.

One local run of Chromium 159 on the RTX 3090 used 96 draws per path,
with a synchronous one-pixel read after each frame. Setup to first draw
starts after the CPU program and ground are available. It includes a
readback. The original layout initialized first and the second could
benefit from shader caching. The setup times are single observations.
Device MB count vertex buffers and ground textures, excluding framebuffers,
host copies and driver memory.

| Scene | Layout | Device MB | Setup to first draw ms | Mean draw ms |
| --- | --- | ---: | ---: | ---: |
| Rain | Original | 116.69 | 150.5 | 0.38 |
| Rain | Compact | 74.70 | 105.1 | 0.41 |
| Fire | Original | 72.75 | 118.3 | 0.59 |
| Fire | Compact and indexed | 43.31 | 94.1 | 0.31 |

The rain control reduced storage with little change in draw time. Its
10,380,622 source runs all remain vertices. The fire has 330,132 static
runs and 8,753,134 remaining vertices. A separate cache-only comparison
increased storage to 78.40 MB while reducing mean draw time from 0.61
to 0.34 ms. Packing recovers that space. The all-pose check compares each
remaining run and every base identity. GPU pixel comparisons are sampled.

~~~sh
node sdk/tiles/check-vertices.mjs "$D"
node sdk/tiles/check-scatter.mjs "$D" --hardware --compare-cache --sync-each
node sdk/tiles/check-scatter.mjs "$D" --hardware --compare-cache --compact --sync-each
bash sdk/tiles/stage-resident.sh "$MOVING_BASE" "$OUT"
# Serve the two subdirectories separately on loopback.
node sdk/tiles/check-resident.mjs "$COVERAGE" http://127.0.0.1:4885/ http://127.0.0.1:4886/
~~~

The progressive player check compares both sites with independent native
processes across the UHD switch, fullscreen, offline seeks, loss, editing
during loss, recovery and an unavailable module. Native and browser paths
share Blood semantics. Independent decoder review remains open.

### Fit the GPU surface to the painting

Use `?gpu=fit` on either staged site. The initial moving edition and
manual 4K upgrade stay available. Once the full edition is loaded, the
GPU keeps its source geometry while the visible surface follows the
display width in device pixels. Round up to a multiple of 48 × 27 so
each of the nine tiles has an integral 16:9 output. Fullscreen reserves
enough pixels for cover in either orientation, capped at 3840 × 2160.
Use `?gpu=resident` for full source resolution at all sizes.

The rendering API accepts `resize(width,height)` after opening the native
grid. Dimensions must divide evenly among columns and rows, with at
least one pixel per tile and no upscaling. A change invalidates every
tile for the next draw. An identical size leaves the retained frame intact.
For a source axis S and destination D, output coordinate j samples
floor((2j+1)S/(2D)). A span edge e therefore lands at
floor((2eD+S−1)/(2S)). This keeps texture fetches and thin strokes aligned
even at exact ties. A one-pixel highlight can disappear at reduced sizes.
Review fine rain at native scale before judging an edit.

| Destination | Visible RGBA MB | Rain ms | Fire ms |
| --- | ---: | ---: | ---: |
| 960 × 540 | 2.07 | 0.278 | 0.211 |
| 1296 × 729 | 3.78 | 0.288 | 0.208 |
| 1920 × 1080 | 8.29 | 0.300 | 0.213 |
| 3840 × 2160 | 33.18 | 0.327 | 0.255 |

[Eight balanced blocks](fit-results.jsonl) per painting and size on
Chromium 159 with RTX 3090 Vulkan. Each block warms 12 draws after
resizing and averages 120 consecutive draws with one pixel read back
after each. These times exclude resizing, composition and presentation.
The table counts a single RGBA surface. After either GPU mode draws,
the player sets the hidden Canvas 2D bitmap to 0 × 0. On context loss
it recreates the 3840 × 2160 destination from the open tiles, then
releases it again on recovery. That removes a nominal 33.18 MB RGBA
surface during GPU playback. The decoded tiles and geometry remain.
Browser allocation and reclamation were not measured. No energy claim follows.

The browser check compares every output pixel at selected samples to
an independently sampled native Blood frame, including a paused resize,
fullscreen, disconnected seeks, context recovery and a missing GPU
module. Replacing the centre with the left edge in the ground shader
failed at forest sample 617 at 336 × 189.

~~~sh
# Use the staged sites and coverage directories described above.
node sdk/tiles/check-resident.mjs "$COVERAGE" "$RAIN_URL" "$FIRE_URL" fit
node sdk/tiles/check-resident.mjs "$COVERAGE" "$RAIN_URL" "$FIRE_URL" resident
for name in rainlight coalglow; do
  node sdk/tiles/check-scatter.mjs "$COVERAGE/$name" --hardware --fit
done
~~~
