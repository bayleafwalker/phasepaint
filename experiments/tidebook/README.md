# The Orchard of Tides

[Enter the bay](https://bayleafwalker.github.io/phasepaint/experiments/tidebook/)

A keeper stands at the water's edge with a light. Across the bay, readers are still awake in the archive. **Leave a light** on the open water between them. Place a second farther out. Each has a position, a birthday and a history of being watched. The points become a constellation in the same order the trees rise out of the bay, farthest first.

Try **In two minutes**, **In a year**, then **In ten years**. Return to **Present**. A preview never tends the plants or writes an older future over a younger present. A recording captures one visit. It cannot respond to where the next viewer plants a light, or which corner of the bay they choose to watch.

The day begins near sunset and takes four minutes. Drag the sky clock to midnight or hold the sky while the lake moves. **Live UTC** returns to the present at real speed. Select clear skies, breeze, mist, showers, storm or snow, or let the weather change with the sky. Stars rotate around a pole, planets wander independently, and distant forest, archive and mountain light return through the moving water.

## The clocks

| Clock | What it changes |
| --- | --- |
| Seconds | Moving readers, lanterns, clouds, ripples, reflections and paper birds |
| First 90 seconds after planting | The first shoot rises from the paper hull |
| Focused viewing | Visible planting sites receive up to an hour of care. The first 90 seconds also brighten the buds |
| Absence of at least 44,712 seconds | Returning to an active view earns a mark. Up to six marks add blossoms and paper birds |
| Tide and season | A 12 h 25 min 12 s tide carries a slower spring-neap modulation. Snow and moon height follow the annual phase |
| Elapsed years | Branches lengthen for ten years. Buds ripen for five. These clocks include time spent away |

These are invented rhythms. The moon, tides and sky are not astronomical predictions. Civil time comes from the device. Fast gestures start anew on page load. Pausing holds the view and suspends attention. Resuming catches up to the device clock. A later preview leaves the present paused if you had paused it. Care counts only while the page is focused, visible, playing, outside previews and field notes, with the planting point in view.

Up to twelve planting records live in local storage on this browser under `phasepaint.tides.v1`. No account, remote state or cross-device synchronization. Multiple tabs can overwrite each other. Clear this history with **Field notes → Clear my lights**. Clearing site data also removes it. Under storage restrictions the current session can still run. Time jumps from changing the device clock affect the result.

## Looking closer

Click to zoom. Drag to pan. Wheel to magnify around the pointer. The Keeper and Archive buttons jump to the two shores. **Explore** frames the high pass, forest shore, village bridge and study. Look for the brush moving behind the study rails and the keeper’s four held poses. On clear nights the Dipper and the W rotate with the star field. Winter veils depend on moon phase. Storm and snow clouds hide the sun and reduce the lake’s glitter. At dawn the colour of the low sun reaches the pine, stone and water. Space on the painting pauses, Escape returns to the whole bay, and the arrow keys pan a focused canvas. While placing a light, Enter plants at the current view centre. Reduced motion starts paused.

The world covers 68,800 × 28,800 addressable pixels (1,981,440,000 locations). WebGL2 evaluates the visible region procedurally. Zoom all the way in for one world pixel per drawing-buffer pixel. Canvas width is bounded from 688 to 3440 pixels, so small screens and very large displays may rescale the buffer. At fit, fine marks can alias. Water samples the same sky and town geometry as the direct view, using a broken reflected ray. Planted trees have their own reflections. The foreground bank occludes both.

The [Blood clock](time.blood) computes growth and bloom. The existing Phasepaint palette kernel updates a 16-entry light ramp. The browser manages input and the journal. The default shader samples four original AI-generated WebP layers for the pine bank, keeper, mountain range and archive. Their fixed source resolutions remain visible under magnification. Wind, lamp light, windows, weather, the lake and new growth use world coordinates. The [procedural edition](https://bayleafwalker.github.io/phasepaint/experiments/tidebook/?lean) substitutes drawn geometry for all four layers. This is a procedural web experiment, separate from the fixed-grid QFP player. The native player cannot open this scene.

## What the viewport costs

The full address space would take 7,925,760,000 bytes as one RGBA8 raster. The 3440 × 1440 colour buffer takes 19,814,400 bytes. The four images total 2,538,434 bytes in the download and 25,165,784 decoded RGBA8 bytes. Those figures exclude browser copies and other GPU resources. The complete successful Blood load was about 2.61 MB before HTTP compression, compared with about 89 KB for the procedural edition. Download size stays constant with viewing time.

One Chromium/ANGLE run on an RTX 3090 at 3440 × 1440, five warmup draws and thirty timed draws per case. Each sample includes uniforms, drawing and a blocking one-pixel readback. Values are median / p95 milliseconds.

| View | Painted | Procedural |
| --- | ---: | ---: |
| Clear sunset | 1.9 / 2.2 | 4.2 / 5.0 |
| Clear midnight | 1.8 / 2.1 | 3.9 / 4.9 |
| Midnight storm, twelve mature trees | 3.2 / 3.5 | 5.3 / 5.7 |

Repeat on the target device before choosing a frame budget. The viewer caps motion at 24 draws per second. These samples exclude scanout, power, load and shader compilation. They give no evidence of sustained 144 Hz or an energy advantage over hardware video decoding.

A movie is a practical way to show a fixed visit with a known camera. A game engine offers scene editing, collisions and streaming at the cost of more runtime machinery. This approach earns its complexity when a visitor can change where a tree grows and when it flowers. For deeper zoom, the next useful experiment is a tiled image pyramid with registered close views of the reader rooms and shoreline. Keep lighting, occlusion masks and reflection coordinates shared across levels. Test seams while panning and cap decoded tile memory. For larger worlds, stream artist-authored local histories and materials by region and evaluate only visible events.

## Reproduce

From the repository root, serve with `python3 -m http.server 8080 --bind 127.0.0.1` and open [the local viewer](http://127.0.0.1:8080/experiments/tidebook/). Rebuild the clock with Blood 0.0.25, Clang and wasm-ld on PATH. The checks use Node, Playwright and a Wayland Chromium executable selected by CHROME.

```sh
bash experiments/tidebook/build.sh
node experiments/tidebook/check.cjs
LEAN=1 node experiments/tidebook/check.cjs
MEASURE=1 node experiments/tidebook/check.cjs
LEAN=1 MEASURE=1 node experiments/tidebook/check.cjs
node experiments/tidebook/check.cjs --inject  # expected failure, placement lost
```

The check samples the actual WebGL pixels, compares a native tile at two camera origins, moves a planted light, compares care histories at equal time, verifies reload and simulated return, and tests mobile layout. It uses a fresh browser context. The long horizons are simulated. No decade-long durability claim follows from these checks.

## A closer view and a portable study

At close range `close.glsl` samples nearby pigment values to guide short
brush marks. It retains the centre alpha so details stop at cutouts. These
marks extend a finite painted source. Extreme magnification can still reveal
the original shapes. The [indexed daylight study](../directions/#the-colour-of-a-day)
uses the same landscape on a fixed grid, with a Blood browser renderer and
a short native pack. Use this WebGL view for moving sky geometry and the
history of the lights you planted.
