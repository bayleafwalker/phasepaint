# The Orchard of Tides

[Enter the bay](https://bayleafwalker.github.io/phasepaint/experiments/tidebook/)

A keeper stands at the water's edge with a light. Across the bay, readers are still awake in the archive. **Leave a light** on the open water between them. Place a second farther out. Each has a position, a birthday and a history of being watched. The points become a constellation in the same order the trees rise out of the bay, farthest first.

Try **In two minutes**, **In a year**, then **In ten years**. Return to **Present**. A preview never tends the plants or writes an older future over a younger present. A recording captures one visit. It cannot respond to where the next viewer plants a light, or which corner of the bay they choose to watch.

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

Click to zoom. Drag to pan. Wheel to magnify around the pointer. The Keeper and Archive buttons jump to the two shores. Space on the painting pauses, Escape returns to the whole bay, and the arrow keys pan a focused canvas. While placing a light, Enter plants at the current view centre. Reduced motion starts paused.

The world covers 68,800 × 28,800 addressable pixels (1,981,440,000 locations). WebGL2 evaluates the visible region procedurally. Zoom all the way in for one world pixel per drawing-buffer pixel. Canvas width is bounded from 688 to 3440 pixels, so small screens and very large displays may rescale the buffer. At fit, fine marks can alias. Water samples the same sky and town geometry as the direct view, using a broken reflected ray. Planted trees have their own reflections. The foreground bank occludes both.

The [Blood clock](time.blood) computes growth and bloom. The existing Phasepaint palette kernel updates a 16-entry light ramp. The browser manages input and the journal. Six shader fragments draw the landscape. This is a procedural web experiment, separate from the fixed-grid QFP player. The native player cannot open this scene.

## Reproduce

From the repository root, serve with `python3 -m http.server 8080 --bind 127.0.0.1` and open [the local viewer](http://127.0.0.1:8080/experiments/tidebook/). Rebuild the clock with Blood 0.0.25, Clang and wasm-ld on PATH. The checks use Node, Playwright and a Wayland Chromium executable selected by CHROME.

```sh
bash experiments/tidebook/build.sh
node experiments/tidebook/check.cjs
node experiments/tidebook/check.cjs --inject  # expected failure, placement lost
```

The check samples the actual WebGL pixels, compares a native tile at two camera origins, moves a planted light, compares care histories at equal time, verifies reload and simulated return, and tests mobile layout. It uses a fresh browser context. The long horizons are simulated. No decade-long durability claim follows from these checks.
