# A question that lasts ten minutes

Hold the mail rack at ten seconds. Over the next ten minutes the lighthouse and water should keep moving and the rack should keep all 57 letters. The trial uses the actual published slides, including controls and captions. It also checks the ferry in motion, with the boat held, and with every clock held.

See the [observations and limits](RESULTS.md) for the recorded trials. The observer lives outside the delivered presentation.

## Reproduce

Use Node 24, Chromium and the project dependencies. Run from the repository root.

```sh
export CHROME="$(command -v chromium)"
node --test --test-isolation=none present/stage/device/trial.test.mjs present/display-meter.test.mjs present/display-feedback.test.mjs
dir="$(mktemp -d)"
node present/stage/build.mjs "$dir/talk"
node present/stage/device/run.mjs "$dir/talk" --headless > "$dir/headless.json"
node present/stage/device/report.mjs "$dir/talk" "$dir/headless.json"
```

For a separate offscreen observation, replace `--headless` with
`--diagnose`. This adds a 100 ms interval on the page's main thread.
Each window records the longest gap between writes and the longest
single stretch without a timer callback **within that gap**. Both lists
include the window edges. A delay elsewhere in the minute cannot inflate
the overlap. The counter measures a coincidence, which can have several
causes. The extra wakeups change the workload. Keep this mode separate
from ordinary trials and physical energy measurements.

The offscreen control runs in real time with Chromium's GPU disabled. It measures the application, the pixel buffers it submits and browser CPU time. Its reports cannot carry physical presentation or energy measurements.

The physical trial additionally needs a Wayland desktop with presentation feedback, GPU-enabled Chromium, Bash and GNU grep. Use an AMD board with a readable `power1_average` sensor and a matching libdrm device list, or an NVIDIA board with the NVML cumulative energy counter and Python 3. See the [meter setup](../../DISPLAY.md#reproduce). The browser opens in a visible window. Keep it visible on one output. Closing it ends the trial.

```sh
# For AMD, select the actual rendering board, for example
export PP_AMDGPU=card1
export PP_AMDGPU_IDS=/usr/share/libdrm/amdgpu.ids
node present/stage/device/run.mjs "$dir/talk" --smoke > "$dir/check.json"
node present/stage/device/run.mjs "$dir/talk" --display > "$dir/display.json"
node present/stage/device/report.mjs "$dir/talk" "$dir/display.json"
```

For NVIDIA, unset both AMD variables. The short run takes about twenty seconds. Expect roughly twelve and a half minutes for either full run. Each accepted window is reported on standard error. The report reader rechecks the publication hashes, loaded media, order and length of all windows, and continuity of the hold. It rejects smoke tests and incomplete runs.

The harness verifies every file against the edition manifest and compares the engine, ferry and post office with the actual public repository binaries. Playwright fulfils requests from the verified bytes in memory with external networking disabled. This excludes hosting latency. The page uses a 960 × 580 CSS pixel viewport at device scale one. A small notice identifies the test, and the content ignores input for the duration.

## What the counters mean

- A paused control lasts ten seconds. The two twenty-second ferry conditions switch order around the long hold. The boat's eastern hold fixes its lamp at column 105. The water still has to change.
- Ten consecutive one-minute samples use a single visit to the post office. Playback continues between samples while results are collected. The measured windows exclude those short gaps. The continuous count and maximum gap cover the whole visit from the first sample through final collection. The probe checks the 60 pigeonholes at the start and at every canvas write. It also counts positions of the lighthouse lamp and patterns of reflected sunlight.
- `writes` counts calls to the slide canvas. `updates` counts complete RGBA buffers differing from the preceding image, including a comparison with the image at the start of the window. The probe owns its reference copy because the engine can reuse storage. Its CPU work is included.
- For a reference, the [cycle test](trial.test.mjs) holds the same 57 letters and renders every authored tick through four seconds at 144 ticks per second. It finds 64 changes of layer pose, 58 changes of picture and 57 distinct pictures. Some pose changes leave all pixels untouched. Pictures last 3 to 24 ticks (20.8 to 166.7 ms). A minute contains 15 such cycles, or 870 transitions at the source. A browser can skip a short pose when it runs late. Counts alone cannot identify which poses a viewer saw.
- `presentations` counts Wayland presentation callbacks for this temporary browser during the power window. They may include the browser controls. Identical counts cannot establish a one-to-one mapping between a canvas write and a physical scanout. The display refresh period differs from the longer gaps between intentional changes in the painting. A light sensor would be needed to observe the panel itself.
- The full display run first checks that the compositor is presenting the browser. Wayland can discard all the frames of an obscured window while the page reports visibility. The runner rejects hidden pages, resizes, ambiguous refresh periods, an inactive light or water, and pauses exceeding two seconds in active windows, including their edges. The paused control must have no canvas writes.
- Browser CPU time sums the deltas from Chrome's process counters for matching process IDs and types at each edge of a window. `churn` flags unmatched endpoints. A short-lived process between endpoints can be missed. During a pause, a previously nonzero counter can show no increment. A reported zero then means no change at the counter's resolution. Active windows must show CPU progress. The counters exclude the compositor and unrelated applications.
- GPU board energy includes unrelated work on that board. On AMD the [meter](../../display-meter.mjs) integrates sensor readings over measured intervals, with a nominal 100 ms period and an upper bound of 500 ms between samples. These readings omit the rest of the system, including the display. Changes in background work can overwhelm any difference due to the player. Keep trials on different outputs and devices separate.

The tests substitute a different build, move the ferry off its hold, present the wrong number of letters, reuse and mutate a frame, remove presentation evidence and reset counters. Each must invalidate its corresponding observation.

If a window fails validation, the runner stops with `complete: false`. Look
for the failed sample and reason under `rejected`. A long gap between
presentations, missing feedback at a window edge and a low count have
separate messages. The report reader refuses any rejected observation.
Keep the incomplete run separate when repeating the trial.

The `setup` list gives the time from local navigation to a visible canvas,
before the one-second settle and the timed window. A setup entry without
`canvasMs` means the canvas never became ready during that attempt. The
setup wait allows 30 seconds. The two-second limits on moving pictures
and presentation feedback apply throughout measurement.

Where Linux exposes the current control group's CPU counters, each window
includes `group`. Its quota, total CPU usage and throttling also cover other
work in that group. Use them to understand contention. Only `browserCpuMs`
uses the browser process counters.
