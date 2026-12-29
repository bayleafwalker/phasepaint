# The limits of a tile

Run `node experiments/limits/run.cjs` from the repository root with Playwright, CHROME and a hardware WebGL2 Wayland session. Use `--stall --cpu` to skip timed draws and check that the independent BigInt sample oracle catches the warmup left in the buffer. Use `--cpu` to skip GPU work or `--inject` to flip a byte in GPU readback and see the comparison fail. No patterns are shown on screen.

Each pixel receives a new deterministic hash of x, y and time. It selects among 4,096 keys in 256 banks. The CPU run uses Chromium with GPU disabled, JS for the keys and the shipping Blood Wasm scatter kernel. A separate GPU run computes the equivalent colour entirely in the fragment shader. The browser still submits commands from the CPU. The shader is an experimental second implementation of this operation.

We compared the SHA-256 digests of three complete 1024² RGBA tiles, including the last tile of a 2³² × 2³² address space at tick 2³²−1. All matched. The deliberate error failed. Only the sampled coordinates are tested. Allocating a flat image of that size would be absurd.

| Side | Timed draws | CPU draws/s | GPU draws/s |
| ---: | ---: | ---: | ---: |
| 16 | 4096 | 379,259 | 3,894 |
| 256 | 512 | 929 | 2,051 |
| 1024 | 256 | 178 | 6,184 |

One Ryzen 7 7800X3D and RTX 3090 run with Chromium 159. Eight warmups per size. Each GPU draw includes a one-pixel synchronization read, which dominates tiny jobs. The shortest CPU batch lasted just 10.8 ms. The largest batch covered 268,435,456 changing samples in 1.441 s on CPU and 41.4 ms on GPU. Framebuffer allocation stays bounded. These rates exclude display and full-frame transfer. Asking the native Wayland demo for 1,000 Hz with live stats gave 999 submission intervals in 1.305 s, about 765 calls/s. No physical display rate follows from these numbers.

## Night Mail navigation

From the repository root with Node 24, Playwright and `CHROME` pointing to Chromium, run the viewer without a server.

```sh
node experiments/limits/navigation.cjs --preview
node experiments/giga/bench.cjs --local --software --inhabited-only
node experiments/giga/bench.cjs --local --software --art-only
```

The navigation check forces a 503, stalls the second shader response and restarts the load while switching from Train to Room. It compares 14 entire 860 × 360 frames against fresh shading, checks three world coordinates per frame through a 1:1 camera and requires an actual cache hit. It exercises rapid reversals, idle sleep, four world corners, water, a room, a real mouse wheel, synthetic pinch cancellation, viewport changes through 3440 × 1440, WebGL loss and restoration, and simulated document visibility. Use `--preview` for session-local `/tmp/night-{room,water,edge}.png` captures. Use `--inject` to flip a byte in the room comparison. Use `--hardware` to require hardware rendering.

On Chromium 159 with SwiftShader, all 4,334,400 pixels and 42 sampled coordinates matched. Seventeen alternating pan events produced one submission. The paused view drew zero additional frames over two callbacks. The injected mismatch failed at byte 3439. The room capture exposed an off-centre figure, now framed between the curtains. The sail and water showed continuous ripples, and the corner reached the night sky without a blank strip. The focused gesture check observed 1,183 changed silhouette pixels for the train passenger and 999 in town. Freezing the gesture failed with zero passenger silhouette changes. Hardware mode rejected the software renderer. This run establishes no display cadence or hardware speedup.

## Compositor feedback and draw time

[Recorded measurements](presentation.json) from Chromium 159, an RTX 3090
and a 3440 × 1440 drawing buffer. Night Mail uses the Blood Wasm palette
and a WebGL2 fragment shader. Night Mail's artwork advances at 240 ticks/s.
It can skip ticks between draws.

| View | GPU draw p50 (ms) | CPU submit p50 (ms) | Chromium display events/s | Display interval p95 (ms) |
| --- | ---: | ---: | ---: | ---: |
| Overview, Weston | 0.801 | 0.025–0.040 | 137.1–141.3 | 8.49–10.03 |
| Room, Weston | 0.938–0.939 | 0.025–0.050 | 138.7–142.6 | 6.95–8.93 |
| Overview, browser headless | 0.707 | 0.070 | 59.8 | 19.89 |
| Room, browser headless | 0.941 | 0.065 | 60.0 | 18.16 |

The ranges cover three 1.5-second captures per view on a private Weston 16
virtual output set to 144 Hz. Blood palette and upload-call medians were
each 0.005–0.010 ms, near timer resolution. These are parts of submission.
Disabling the Chromium frame limit and GPU vsync in a separate headless run
yielded only 67.1 and 63.3 display events/s. The renderer can finish inside
a 6.94 ms budget and still miss that cadence at the compositor.

The GPU query times the rendering commands asynchronously. CPU times include
submission of the elapsed query. The harness brackets the steady view with
performance marks and counts Chromium's `Display::FrameDisplayed` trace
events inside the same window. Frames already in flight can cross its edges.
Counts refer to the isolated browser surface. Events have no per-draw
identity here. Neither headless output measures scanout, physical missed
frames, end-to-end response or energy. A missing timer produces null. Lost
trace data, mixed compositor threads or missing display feedback fail the run.

For a separate synchronized check, `bench.cjs --local` swept all 400 tiles
in 614.6 ms with 360 distinct centre colours. Its 384 overview and 384
roaming draws, each including a one-pixel read, had p95 times of 3.2 and
2.5 ms. The hardware navigation check matched all 4,334,400 pixels.
The injected room mismatch failed at byte 3,439.

### Reproduce

Use the repository Playwright install and `CHROME` pointing to Chromium.
For a virtual Wayland output, set `WESTON` to Weston 16 or put it on
PATH. The script creates its own Wayland socket and runs Chromium with
a full client window there. The renderer name in each result identifies
the actual device selected. This virtual output requires working GL.

```sh
node --test experiments/limits/presentation.test.cjs
node experiments/limits/presentation.cjs
node experiments/limits/presentation.cjs --uncapped
bash experiments/limits/virtual-display.sh
node experiments/limits/navigation.cjs --hardware
node experiments/giga/bench.cjs --local
```

Append `--inject` to either presentation command to discard the trace and
verify that missing timestamps fail. A nonexistent `CHROME` also fails the
virtual-output wrapper when the compositor itself exits successfully.

## Whole-board energy during playback

[Paired measurements](energy.json) use the NVIDIA cumulative energy counter
with one RTX 3090, Weston 16's private 144 Hz virtual GL output and Chromium
at 3440 × 1440. Each block contains all three conditions. The six blocks
cover every ordering once. The loaded painting stays in the same browser
with Stats open throughout. In each window the player is either paused,
playing the ordinary moving overview, or blending eight neighbouring poses
per frame with its built-in stress control. Paused windows require zero
new submissions. The dense workload must keep all eight passes running
throughout the measurement. The usual 100 ms stall protection stays active.

| Condition | Submissions in six windows | Mean submissions/s | Mean board watts | Paired W above paused, mean ± SD | Paired range (W) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Paused | 0 | 0 | 42.0 | — | — |
| Moving | 2,958 | 140.8 | 52.6 | 10.6 ± 3.3 | 6.6–15.6 |
| Eight passes | 2,982 | 141.9 | 115.3 | 73.3 ± 6.1 | 67.6–82.1 |

On this workstation the eight-pass setting used about 62.7 W more than
ordinary motion (paired SD 3.5 W) at a similar submission rate. Keeping
that load opt-in matters for a long-running wallpaper. The 2026-12-29
measurement completed all 18 windows without a retry. The deliberate
missing-meter run failed before reporting power.

The meter polls NVML's cumulative millijoules about every 10 ms against the
same monotonic clock as the host. A settling interval of 1.5 seconds precedes
each 3.5-second observation. Average watts use the counter change between
the first and last observed increments within the window, divided by elapsed
milliseconds between those reads. The JSON includes elapsed time, increments,
poll counts, endpoint offsets and the actual energy difference. Submission
rates use the full observation window. Read and page-query times introduce
edge uncertainty. The sensor updates less often than it is polled, and
its internal timing and calibration are unknown.

An earlier run stopped on a meter gap during window 11. None of those ten
complete windows enter the results. The harness requires an observed
increment within 350 ms of either edge, at least ten counter changes spanning
2.5 seconds and no polling gap above 100 ms. A failed gap check repeats the
entire affected three-condition block once, retaining the reason in the JSON.
A stalled or reset meter still fails immediately.

Differences use a baseline in the same block. SD is the sample standard
deviation over six paired differences. These short intervals share a driver,
thermal state and background workload. Their variation gives a sense of
repeatability on this system. It cannot establish process-specific consumption,
whole-system power, physical display energy, or a portable power budget.
The paused view retains graphics resources and the compositor. Moving and
dense samples also include Stats updates. All readings include unrelated
work on this GPU.

### Reproduce the energy comparison

Use the virtual-display prerequisites above, Python 3 and a single NVIDIA
adapter whose NVML supports cumulative energy. A mismatch between the browser
renderer and the metered device stops the run. The test drives the ordinary
stress control for about 30 seconds in total and can raise power and fan
speed. Allow about two minutes for the complete run.

```sh
node --test experiments/limits/energy.test.cjs
bash experiments/limits/virtual-display.sh --energy > /tmp/night-mail-energy.json
```

Add `--inject` after `--energy` to discard meter samples and verify that
the run fails. Synthetic checks also exercise counter reset, missing reads,
paused draws, early stress cancellation and incorrect pass counts.
