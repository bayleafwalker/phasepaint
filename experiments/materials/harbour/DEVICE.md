# Physical playback on Wayland

From the materials directory, build both packs using [the Harbour recipe](README.md).
Use Node 24, Playwright, Python 3, Bash, GNU grep and a real Wayland session
with Chromium and an NVIDIA GPU exposing NVML cumulative millijoules.
Set `CHROME` to the browser executable. Set `PP_NVML` to the path of
`libnvidia-ml.so.1` if it is outside the dynamic loader search path.

```sh
node harbour/device.mjs 30 > playback.json
```

A visible window runs the waterfall at 24 logical samples per second.
Leave it on one physical output, visible and unoccluded. The duration
argument specifies seconds per active window (3–300). After warmup, two
held periods bracket full, partial, partial and full upload windows.
Each active window repeats the same portion of the tended branch beginning
at 450 s. The room always computes damage. Only texture upload changes.
The held window keeps the animation callback alive without drawing.

The browser must identify the GPU named by NVML device zero. Wayland
presentation feedback must use CLOCK_MONOTONIC. Only presentation protocol
lines from this browser are captured in a private temporary directory.
The report groups compositor timestamps inside the same monotonic windows
as the hardware counter samples. Intervals include all reported browser
surface presentations and cannot identify exactly which logical frame was
shown. Refresh periods and feedback flags are preserved. A draw, a display
refresh and a compositor presentation count different things.

The energy includes other GPU activity and display scanout. CPU, monitors
and wall power are outside the counter. Repeat with background load controlled,
record display modes and driver, and check the two held windows for drift
before inferring savings. A change in submitted pixels alone proves nothing
about device energy. Keep mobile devices and non-NVIDIA hosts separate.

## Workstation observation, 30 December 2026

[Recorded windows](wayland-3090.json) on an RTX 3090, driver 620.85.02,
Chromium 159, Hyprland, 3440 × 1440 at 143.975 Hz with a second
2560 × 1440 display at 59.951 Hz. The WebGL canvas had 1,238,400 pixels.
The browser viewport was 1100 × 720. Reported refresh was 6,945,650 ns.

| Upload | Draws | Presentations | Median gap | p95 gap | Board energy | Mean board power |
|---|---:|---:|---:|---:|---:|---:|
| Full | 720 | 720 | 41.73 ms | 48.72 ms | 1478 J | 49.11 W |
| Partial | 718 | 718 | 41.73 ms | 55.64 ms | 1293 J | 42.33 W |
| Partial | 715 | 714 | 41.73 ms | 62.22 ms | 1469 J | 48.65 W |
| Full | 699 | 699 | 41.73 ms | 69.55 ms | 1469 J | 48.71 W |

Four 30 s windows yielded 2,851 presentations for 2,852 draws. The longest
interval was 187.78 ms. Energy windows included meter overhead and lasted
30.10–30.55 s. Held board power moved from 43.71 W to 39.44 W, more
than the difference between the two modes' mean powers. Neither a reliable
energy saving nor uninterrupted 24 fps follows from this run. Keep both
upload modes for further paired measurements.
