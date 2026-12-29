# What the graphics board spends on a minute of rain and fire

This local comparison samples six parts of each minute. It measures the
whole RTX 3090 board while other work continues on the desktop. CPU,
display and battery energy remain unmeasured.

## Results

Six windows per row on Chromium 159.0.8154.107 with ANGLE Vulkan and
driver 620.85.02. W is the mean board power. Δ is the mean paired
difference from the paused timer in the same block. SD is its sample
standard deviation. Rates include the final synchronization.

| Painting | Path | W | Δ W | SD W | Samples/s |
|---|---|---:|---:|---:|---:|
| Fire | Paused | 42.36 | 0 | 0 | 0 |
| Fire | Canvas | 41.45 | −0.91 | 0.50 | 59.95 |
| Fire | Packed | 41.80 | −0.56 | 0.88 | 59.80 |
| Fire | Resident | 42.35 | −0.01 | 0.40 | 58.69 |
| Fire | Compact | 41.94 | −0.42 | 0.92 | 59.61 |
| Fire | NVDEC | 43.64 | +1.28 | 1.05 | 61.97 |
| Rain | Paused | 42.47 | 0 | 0 | 0 |
| Rain | Canvas | 41.56 | −0.91 | 0.54 | 59.95 |
| Rain | Packed | 42.72 | +0.25 | 0.67 | 59.88 |
| Rain | Resident | 42.16 | −0.31 | 0.33 | 59.47 |
| Rain | Compact | 42.18 | −0.29 | 0.48 | 59.47 |
| Rain | NVDEC | 43.80 | +1.33 | 1.69 | 61.97 |

The paused windows themselves averaged 4.20% and 5.68% decoder use.
Some drawing windows used less board power than their paired baselines.
These negative differences cannot be interpreted as energy savings.
The NVDEC differences ranged from −1.73 to +3.43 W across the two
paintings. Seeking and FFmpeg pacing produced shorter windows in some
blocks. The measured decode rate exceeded the nominal 60 Hz.

A final read can drain queued GPU work. An offscreen draw need never
reach a display. The CPU cost of Canvas is outside this meter entirely.
For an energy comparison, repeat with isolated background load, matched
presentation deadlines, an actual display, both players presenting
equivalent pictures and a whole-device meter. Repeat on a phone.

## Reproduce the comparison

Use the [minute matrix](MINUTE.md) for the H.264 CRF 20 files and
[stage the resident player](../tiles/README.md#compact-resident-geometry)
for the two sites. Run on a single NVIDIA GPU with NVML energy counters,
Chromium with Vulkan, Playwright, Node and FFmpeg with h264_cuvid support.
From the repository root run the following, keeping the raw log in a
fresh directory.

~~~sh
node --test experiments/limits/energy.test.cjs sdk/study/power-report.test.mjs
node sdk/study/power.mjs "$SITES" "$VIDEOS" > "$OUT/windows.ndjson"
node sdk/study/power-report.mjs "$OUT/windows.ndjson"
node sdk/study/power-report.mjs sdk/study/power-windows.ndjson
~~~

Both input directories have coalglow and rainlight children. The runner
checks edition and video hashes against the technical matrix. It keeps
all four paths loaded, warms each up, then turns the browser offline.
The six orders put each mode in each position once and each adjacent
ordered pair together once. Blocks begin at 0, 9, 18, 27, 36 and 45
seconds. Allow two seconds to settle before measuring roughly four.
The timer skips overdue samples. A final pixel read synchronizes drawing.
Reported rates count work submitted to an offscreen surface. No physical
presentation timestamps were recorded.

Canvas writes all nine RGBA tiles. Packed uploads changed cells or dense tiles to WebGL.
Resident keeps the original geometry on the GPU. Compact packs the moving
geometry and indexes static ink. Paused runs the timer without drawing.
NVDEC decodes a local file into GPU memory at playback speed through
FFmpeg, without downloading or displaying the frames. Its window follows
the first progress reports reaching 120 and 360 frames. Progress reporting
can shift the endpoints by a few frames.

Each power estimate divides the counter change by elapsed time between
changed counter readings inside the window. The report checks all 72
windows, including poll gaps, sample counts, order and counter arithmetic.
The retained [observations](power-windows.ndjson) contain per-window
summaries. The individual polls are transient.
