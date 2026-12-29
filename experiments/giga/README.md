# The Night Mail

A train passes through the mountains above a lantern fleet. Follow its carriage windows to see a cup being raised, a book opened and a traveller walking down the aisle. Jump to town for a look behind the curtains. The rigging and sailcloth pass in front of the harbour while their broken reflections start at each hull.

Serve the repository root with `python3 -m http.server 8080 --bind 127.0.0.1` and [open the viewer](http://127.0.0.1:8080/experiments/giga/). It needs WebGL2. Try [the upstairs room](http://127.0.0.1:8080/experiments/giga/?tour=room&still), pan with the arrows and press Space to watch the figure move. Press Escape for the whole crossing. The camera keeps the same world rectangle through a resize or device scale change. The drawing buffer follows the displayed painting in device pixels up to 3440 × 1440.

| Control | Action |
| --- | --- |
| Train · T | Follow the passengers at 20×. When the carriage leaves the frame, the whole scene cuts ahead to second 16 for the next arrival. This skips about 7.65 seconds of the 24-second loop. Selecting Train while it is offscreen also cues that arrival. |
| Town · C | Look into the houses under the viaduct. |
| Room · R | Frame a single inhabited window at 80×. |
| Fit · Escape | Return to the panorama and stop any stress run. |
| Click or tap | Centre a 20× detail, or return to Fit from 20× and closer. |
| Wheel, pinch, + or − | Zoom about the pointer, pinch midpoint or screen centre. |
| Drag or arrows | Pan and release tracking. Hold Shift with arrows for larger steps. |
| Play / Pause · Space | Pause or resume. Reduced motion starts paused. |
| Stats · S | Show submitted fps, CPU submission time, sampled drawing cost, grid size and GPU load controls. |

Link to `?tour=train`, `?tour=town` or `?tour=room` for direct entry. Append `&engine=rust` or `&engine=js` to change palette backends. Blood is the default.

### Navigation and recovery

Pick a destination while the painting loads. Restart load cancels the shader request. A failed response or 15-second timeout offers Retry and keeps the selected camera. If the shared palette loader takes over 2.5 seconds the viewer starts with JS. A late response cannot replace the active painting. The shared Wasm fetch can finish in the background. Browser shader compilation can still block input.

Input updates one pending camera. Each animation callback draws the newest view. A hidden tab stops submissions, discards pending GPU timings and freezes the clock. Returning resumes the previous play state without counting the hidden interval. On WebGL loss the viewer waits for the browser to restore the context, rebuilds graphics resources and redraws the current view. A browser that never restores its context still requires a reload.

The scene is procedural. During motion the shader evaluates all visible samples, including water looking back outside the view. This covers departing figures and their reflections. The ink, light and water can change across the entire frame. While paused at detail scale, one RGBA8 texture keeps the visible region plus up to 96 device pixels on each side. An aligned pan inside that margin copies the exact requested rectangle. A fractional device-pixel displacement, new tick, scale, size or larger move requires fresh shading. A held view requests no further frames. No panorama allocation or image tile downloads are needed.

### Optional GPU stress

Open Stats, select a load and press Start. The panorama mode averages eight time samples into each frame using hardware blending. Drifting static computes 32 random samples per pixel on a moving window up to 3440 × 1440 within a virtual 3,440,000 × 1,440,000 field. It visits only a strip of that 4.95-terapixel space.

Runs can increase power draw and fan speed. They end after ten seconds, on an asynchronous GPU sample exceeding 100 ms, on a browser animation-frame gap exceeding 100 ms, on hiding the page or panel, or when stopped. Stop or Escape cancels early. The viewer restores the previous playback state. GPU timers can be delayed by a busy browser or driver. Navigation, resize and context loss also end a run. A draw cannot be preempted; either slow GPU timing or a delayed animation frame stops the run on the next callback.

Stats samples CPU submission time including palette preparation and texture upload calls. The ink and upload figures are portions of that time. GPU draw is the latest asynchronous WebGL elapsed query around the passes or cached copy. Disjoint samples are discarded. The viewer reports an unavailable timer explicitly and never reads pixels for live timing. Input latency runs from the latest camera handler to submission. Merged counts superseded camera requests over the session. Load runs from the latest open attempt to its first submission.

While playing, each half-second sample reports submitted frames per second and median and p95 animation callback intervals. Long intervals accumulate since starting the sample session against a fixed 144 Hz target, even on a 60 Hz host. These are browser callbacks. Live Stats cannot observe presentation timestamps, actual missed display frames or power. The [energy comparison](../limits/README.md#whole-board-energy-during-playback) measures the whole GPU separately. While paused the figures describe one submission. RGBA storage counts the drawing buffer and optional cache, excluding browser and driver overhead.

### Representation

The shader evaluates a 68,800 × 28,800 world in integer pixel coordinates. Zooming in reveals native details. Each device pixel samples its world cell centre. Fit at 3440 × 1440 takes one sample per 20 × 20 cell, so thin lines can alias. At Room scale an 860 × 360 buffer gives one sample per world pixel. The full 1,981,440,000-pixel RGBA image would occupy 7,925,760,000 bytes. The drawing buffer uses up to 19,814,400 bytes and the paused detail cache up to 3632 × 1632 × 4 bytes.

A single Phasepaint patch updates 256 entries across sixteen independent palette rates. WebGL shades the geometry, figures, reflections and lighting. Each shading pass uploads 1 KiB of ink. The 240 Hz clock selects timestamps from a 24-second loop. It can skip ticks between browser animation callbacks.

### Reproduce

Run the [navigation and recovery check](../limits/README.md) with Node 24, Playwright and `CHROME`. Add `--local` to the benchmark commands below to serve only fixed repository fixtures through Playwright.

With the server running, use Node 24, the repository Playwright dependency, Chromium and a hardware-accelerated Wayland session. Set `CHROME` to the browser executable and optionally `ORIGIN` to a different server root. Run from this directory.

```sh
node bench.cjs
node bench.cjs --stress
```

For a quick sail-clipping pixel check on a machine without a hardware GPU, run
`node bench.cjs --software --art-only`. It checks two samples either side of the
waterline and verifies each sample after moving it within the viewport. This uses
SwiftShader and does not measure performance. Add `--cut-sail` to confirm the
check rejects the clipped-sail mutation.

For bounded passenger and room checks, run
`node bench.cjs --software --inhabited-only`. It reads 64 × 64 windows around a
tracked carriage passenger and a town room, verifies repeated seeks and overlapping
viewport origins match exactly, and checks that dark figure silhouettes change over
several animation times. Add `--freeze` to confirm it rejects frozen room animation.
This also uses SwiftShader and does not measure performance.

Check live CPU and GPU timing with `node bench.cjs --timer-check` (or `--software --timer-check` for UI correctness without performance claims). Add `--mock-gpu-timer` to exercise a deterministic 2.00 ms asynchronous result, `--mock-slow-gpu-timer` to verify the >100 ms stress stop, or `--no-gpu-timer` to force and verify the unsupported-extension message.

Check the browser stall guard with `node bench.cjs --software --stall-check`. It blocks the page for 150 ms during stress and verifies that the next animation callback stops the run for a frame gap. Add `--omit-frame-gap-guard` for the negative control; it verifies that the same stall leaves stress active when the guard is removed. These are safety checks, not GPU timing results.

The benchmark tests navigation, all 5,761 palette states through wrap on Blood, Rust and JS, a 64 × 64 overlap at two origins across wrap, moving silhouettes, water, carriages and sail colour above and below the shoreline. The stress check taps Play and Pause in a 320-pixel reduced-motion viewport, cancels an eight-pass run with Fit and lets drifting static finish. For intentional failures use `--inject` for a bad tile pixel, `--cut-sail` for clipping, `--freeze` for stalled gestures, `--skip` to omit a timed draw or `--stall` to freeze the measured view. Use `--uncapped` to remove Chromium frame throttling for a separate experiment.

Before timing, the benchmark renders the expected sample of each frame through a one-pixel scissor at 20×. Timed frames clear to an unused colour and must overwrite it with the expected pixel. The clear and synchronous readback count toward draw time. The skipped draw left the clear colour visible and the frozen sequence diverged at frame 1. This catches missing draws and stalled animation without comparing entire frames.

Historical measurements before responsive navigation and the paused cache follow. On an RTX 3090 with Chromium 159 headless, ANGLE OpenGL and Blood, fit and moving native views took **1.0 ms median** over 384 synchronized draws each after 32 warmups. The p95 times were 3.1 ms for fit and 1.2 ms for native views. Neither set exceeded 6.94 ms. All 400 native tiles at tick 1920 took **869.4 ms** in total. Five individual tiles exceeded 6.94 ms. Each tile used the same framebuffer and a one-pixel readback before reuse. The test samples each tile centre and saves no full panorama. The browser delivered 60.0 callbacks/s over 120 intervals. The workstation user separately observed approximately **144 Hz at 3440 × 1440** in both the panorama and drifting-static views. That observation and the headless callback sample measure different environments. No scanout timestamps were collected.

### Hardware playback evidence

The [presentation harness](../limits/README.md#compositor-feedback-and-draw-time)
uses the normal player loop to compare Blood palette preparation, texture
upload calls, asynchronous GPU elapsed time and Chromium compositor feedback.
It can run on a private 144 Hz Wayland output. The renderer and drawing
buffer are verified before timing. A virtual display leaves physical
presentation unknown.
