# A question that lasts ten minutes

Hold the mail rack at ten seconds on a physical display. Over the next ten minutes the lighthouse and water should keep moving and the rack should keep all 57 letters. The trial uses the actual published slides, including controls and captions. It also checks the ferry in motion, with the boat held, and with every clock held.

## Reproduce

Use Node 24, the project dependencies, a Wayland desktop with presentation feedback, a GPU-enabled Chromium, Bash and GNU grep. Use an AMD board with a readable `power1_average` sensor and a matching libdrm device list, or an NVIDIA board with the NVML cumulative energy counter and Python 3. See the [meter setup](../../DISPLAY.md#reproduce). The browser opens in a visible window. Keep it visible on one output. Closing it ends the trial.

Run from the repository root.

```sh
export CHROME="$(command -v chromium)"
# For AMD, select the actual rendering board, for example
export PP_AMDGPU=card1
export PP_AMDGPU_IDS=/usr/share/libdrm/amdgpu.ids
node --test --test-isolation=none present/stage/device/trial.test.mjs present/display-meter.test.mjs present/display-feedback.test.mjs
dir="$(mktemp -d)"
node present/stage/build.mjs "$dir/talk"
node present/stage/device/run.mjs "$dir/talk" --smoke > "$dir/check.json"
node present/stage/device/run.mjs "$dir/talk" --display > "$dir/display.json"
```

For NVIDIA, unset both AMD variables. The short run takes about twenty seconds. Expect roughly twelve and a half minutes for the full run. Each accepted window is reported on standard error. The final JSON carries a `complete` flag. Only the full run with `smoke: false` can establish sustained playback.

The harness verifies every file against the edition manifest and compares the engine, ferry and post office with the actual public repository binaries. Playwright fulfils requests from the verified bytes in memory with external networking disabled. This excludes hosting latency. The page uses a 960 × 580 CSS pixel viewport at device scale one. A small notice identifies the test, and the content ignores input for the duration.

## Observations

- A paused control lasts ten seconds. The two twenty-second ferry conditions switch order around the long hold. The boat's eastern hold fixes its lamp at column 105. The water still has to change.
- Ten consecutive one-minute samples use a single visit to the post office. Playback continues between samples while the meter and Wayland results are collected. The measured windows exclude those short gaps. The probe checks the 60 pigeonholes at the start and at every canvas write. It also counts positions of the lighthouse lamp and patterns of reflected sunlight.
- `writes` counts calls to the slide canvas. `updates` counts complete RGBA buffers differing from the preceding image, including a comparison with the image at the start of the window. The probe owns its reference copy because the engine can reuse storage. Its CPU work is included.
- `presentations` counts Wayland presentation callbacks for this temporary browser during the power window. They may include the browser controls. Identical counts cannot establish a one-to-one mapping between a canvas write and a physical scanout. The display refresh period differs from the longer gaps between intentional changes in the painting. A light sensor would be needed to observe the panel itself.
- The full run first checks that the compositor is presenting the browser. Wayland can discard all the frames of an obscured window while the page reports visibility. The runner rejects hidden pages, resizes, ambiguous refresh periods, an inactive light or water, and pauses exceeding two seconds in active windows, including their edges. The paused control must have no canvas writes.
- Browser CPU time sums the deltas from Chrome's process counters for matching process IDs and types at each edge of a window. `churn` flags unmatched endpoints. A short-lived process between endpoints can be missed. The counters exclude the compositor and unrelated applications.
- GPU board energy includes unrelated work on that board. On AMD the [meter](../../display-meter.mjs) integrates sensor readings over measured intervals, with a nominal 100 ms period and an upper bound of 500 ms between samples. These readings omit the rest of the system, including the display. Changes in background work can overwhelm any difference due to the player. Keep trials on different outputs and devices separate.

The tests substitute a different build, move the ferry off its hold, present the wrong number of letters, reuse and mutate a frame, remove presentation evidence and reset counters. Each must invalidate its corresponding observation.
