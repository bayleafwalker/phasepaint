# Saved views on a virtual display

Run these commands from the checkout with Playwright, Chromium, Weston
and Python available. Set `WESTON` and `CHROME` to select executables.
The power run requires one NVIDIA device with NVML energy counters.

```sh
bash experiments/limits/virtual-display.sh --layers --trace
bash experiments/limits/virtual-display.sh --layers
node --test sdk/layer-display.test.mjs experiments/limits/energy.test.cjs
```

The launcher creates a private headless Weston output at 144 Hz. Chromium
opens the static SDK with a saved 3,440 × 1,440 PR01 view. The highlight
moves across the last row of a 1,720 × 720 painting. The scattered case
magnifies two layers of independently changing spans from 640 × 360.
Both use 60 Hz samples. See [the canvas test](README.md#canvas-measurements)
for the source fixtures and byte comparisons.

A 1,560-pixel-tall output and an emulated page viewport produced a
misleading result. Full draws registered compositor events while
adaptive highlights produced no usable feedback. Increasing the output
height to 1,800 restored feedback. The launcher now leaves room for
window decorations and checks the canvas against the actual viewport
at both ends of each interval. A virtual output still cannot verify
physical presentation.

## Chromium 159 on RTX 3090

Each condition warms for 1.5 seconds and measures for 3.5 seconds.
In the trace run, the browser reported these display events between
the two page marks. All four windows submitted 210 frames and skipped
zero samples.

| Fixture | Mode | Submissions/s | Compositor events/s | p95 event gap ms |
| --- | --- | ---: | ---: | ---: |
| Highlight | Full | 59.94 | 70.75 | 20.96 |
| Highlight | Auto | 59.96 | 59.94 | 21.93 |
| Scattered | Full | 59.99 | 59.69 | 21.54 |
| Scattered | Auto | 59.93 | 59.64 | 22.01 |

Chromium's `Display::FrameDisplayed` covers the compositor surface,
including unrelated browser updates. The first row shows why dividing
the event count by elapsed seconds cannot give a painting frame rate.
The test rejects missing marks, trace loss, insufficient events and
multiple compositor threads.

## CPU and board measurements

The second command leaves tracing off. It measures paused, full and
adaptive playback, then repeats the conditions in reverse order.
Browser cores are CPU seconds across the browser processes per elapsed
second. The harness rejects process churn and counter resets.
The board meter includes Weston and other GPU work on the machine.
The decoder utilization column helps detect unrelated video playback.
No video decoder is part of these two synthetic fixtures.

| Fixture | Mode | Browser cores, first / second | Board W, first / second | Peak decoder % |
| --- | --- | --- | --- | ---: |
| Highlight | Paused | 0.01 / 0.01 | 34.640 / 20.674 | 0 |
| Highlight | Full | 0.31 / 0.30 | 26.916 / 28.755 | 0 |
| Highlight | Auto | 0.11 / 0.11 | 22.257 / 21.808 | 0 |
| Scattered | Paused | 0.00 / 0.00 | 18.521 / 23.151 | 0 |
| Scattered | Full | 0.22 / 0.22 | 30.135 / 29.380 | 0 |
| Scattered | Auto | 0.25 / 0.24 | 26.877 / 28.208 | 0 |

All active windows reached 59.99–60 submissions/s with zero skipped
samples. The automatic path used 210 patches per highlight window and
24 per scattered window. Its CPU advantage depended on spatial locality.
On scattered motion the periodic checks for a return to sparse changes
cost CPU even though every pixel still went to the canvas.

Paused highlight power drifted by 13.966 W across the pair. That exceeds
the differences between active modes. These readings cannot establish
energy savings. A credible energy comparison still needs longer stable
baselines, whole-device measurements, hardware-decoded matching video
and physical presentation checks. Mobile results remain open.

## Retrying patches when motion narrows

The first run above used a fixed interval of 24 direct submissions.
The revised element checks the intersection of the pose bounds with
the camera during widespread motion. See [adaptive magnification](README.md#adaptive-magnification)
for the retry bound and exceptions.

A second run on the same virtual output produced the following pairs.
Each active window advanced without skipping any samples.

| Fixture | Mode | Browser cores | Patches | Board W |
| --- | --- | --- | --- | --- |
| Highlight | Paused | 0.01 / 0.01 | 0 / 0 | 32.495 / 22.682 |
| Highlight | Full | 0.32 / 0.31 | 0 / 0 | 27.296 / 28.988 |
| Highlight | Auto | 0.11 / 0.11 | 210 / 210 | 22.035 / 21.178 |
| Scattered | Paused | 0.00 / 0.00 | 0 / 0 | 19.427 / 22.992 |
| Scattered | Full | 0.23 / 0.22 | 0 / 0 | 26.456 / 31.109 |
| Scattered | Auto | 0.22 / 0.23 | 6 / 6 | 30.305 / 26.788 |

The scattered CPU ranges now overlap. Two short windows cannot
establish a sustained advantage. Board power still varies substantially.

`node sdk/bench-layer-canvas.mjs --zoom --mixed` switches between 300
marks and a single highlight. It checks every output pixel against a
direct draw and counts transitions between two highlight poses that
remained on the direct path. With the previous scheduler 38 of 97
such transitions remained direct. The new scheduler returned to patch
mode on all 131 of 131 observed transitions in a 180-frame run. The
readbacks interfere with timing, so the two runs visit different samples.

`PP_FRAMES=54 node sdk/bench-layer-canvas.mjs --zoom --held` holds
one of the scattered clocks at one third of a turn. Both automatic
windows must spend exactly six submissions in patch mode. The final
canvas must match a fresh draw with the same hold.
