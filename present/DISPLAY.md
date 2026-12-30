# Canal lock playback on a physical display

The [byte comparison](VIDEO.md) answers how much travels. This check asks how the browser presents those two versions on a running desktop.

## Reproduce

Use the repository dependencies on Node 24, a Wayland session with presentation feedback, Python 3, GNU grep, Bash and an NVIDIA GPU with NVML cumulative energy counters. Use Chromium with H.264 playback, FFmpeg with libx264 and ffprobe. The benchmark opens one visible browser for about three and a half minutes. Leave it visible on one output. Run from `present/`.

```sh
export CHROME="$(command -v chromium)"
# Set PP_NVML to the full libnvidia-ml.so.1 path if needed.
out="$(mktemp -d)"
node measure-video.mjs "$out/lock.mp4" > "$out/encode.json"
node measure-display.mjs "$out/lock.mp4" "$out/encode.json" > "$out/display.json"
node --test --test-isolation=none display-feedback.test.mjs
```

The optional MP4 destination must be new. The device run checks the encoded video, artwork and renderer against the digests from that encode. The browser has networking disabled. Both versions use a 1200 × 600 stage with diagram labels. The viewport includes another 104 pixels for the controls in the last playback.

1. Warm the stage, then hold a still for ten seconds. Draw the SVG at the 24 Hz positions used for the encode. Select the current position from elapsed time, skipping elapsed slots on a late callback.
2. Play the MP4 twice, repeat the SVG pass and hold again. The two orders expose warmup or drift. Playback starts at zero in every case. The video loads from memory with the browser's selected decoder.
3. Run the full interactive player once at normal speed with labels, headings, captions and ambient motion. Hold a still again. The talk targets up to 60 updates per second and can render several poses inside a single 24 Hz interval. Treat it as a different workload.

A **slot** is one of 816 distinct 24 Hz intervals. The SVG counter observes timeline positions submitted to the reader. For video, `requestVideoFrameCallback` observes media timestamps and `getVideoPlaybackQuality` supplies the browser's dropped-frame count. For the talk, the sample counter observes distinct presentation positions from the player. A callback can be late, and the same image can occupy several intervals.

The [feedback reader](display-feedback.mjs) counts compositor reports for the temporary Chromium process in each CLOCK_MONOTONIC window. It rejects missing or mixed refresh periods during playback. These reports cannot identify the exact image shown at the panel. The interval percentiles describe browser surface presentations. Optical response, monitor power and CPU energy are outside the measurement.

[The meter](../experiments/materials/harbour/meter.py) reads cumulative energy on device zero. The test checks the WebGL renderer's GPU name against that device. The entire board, other applications and both display outputs contribute to the readings. The interval includes meter call overhead. Compare surrounding holds before attributing a power difference to the tested player.

## Workstation observations on 30 December 2026

[First run](display-3090.json) using [the initial host](https://github.com/bayleafwalker/phasepaint/tree/bfed1b95f5907c1391ff962aed7bec35202138e7/present). Chromium 159.0.8154.112 used the FFmpeg software video decoder and ANGLE on an RTX 3090, driver 620.85.02. Hyprland had 3440 × 1440 at 143.975 Hz and 2560 × 1440 at 59.951 Hz, both scale 1. Every active measurement reported a 6,945,650 ns refresh period and feedback flags 5. Other workstation activity continued throughout.

| Mode | Slots observed | Surface presentations | Median / p95 gap (ms) | Max gap (ms) | Board energy (J) | Mean power (W) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Still, 10 s | 0 | 0 | — | — | 1,176 | 117.04 |
| SVG | 805 | 804 | 41.73 / 90.41 | 104.32 | 3,971 | 116.62 |
| H.264 | 635 | 655 | 41.73 / 104.30 | 111.27 | 3,953 | 115.27 |
| H.264 | 767 | 778 | 41.73 / 76.50 | 292.10 | 3,987 | 116.13 |
| SVG | 811 | 810 | 41.73 / 41.76 | 187.80 | 3,969 | 116.61 |
| Still, 10 s | 0 | 0 | — | — | 1,163 | 115.77 |
| Initial talk | 801 | 1,562 | 20.86 / 20.90 | 97.37 | 4,006 | 117.64 |
| Still, 10 s | 0 | 0 | — | — | 1,152 | 114.71 |

Chromium reported 162 and 38 dropped video frames. Both media paths had long gaps. Mean SVG board power across its two runs differed from mean video board power by 0.91 W. The surrounding still measurements drifted by 1.26 W before the talk began. The data does not establish an energy advantage or a comparison with hardware video decoding.

## Scheduling correction

The first player measured each delay from the most recent draw. On a 144 Hz display, it waited three refreshes per update, producing 48 updates per second under ideal conditions. The article figure used every refresh. The updated hosts calculate a display slot from elapsed time since the first callback. A half-millisecond tolerance absorbs timestamp rounding. Late callbacks select the current position directly. A visibility change resets the time origin.

[The controlled check](cadence-check.mjs) drives the real browser hosts with timestamps rounded to tenths of a millisecond. Run it against the loopback server with `node cadence-check.mjs`. For two seconds of simulated 144 Hz callbacks, the first hosts observed 96 and 288 updates. Both updated hosts observed 120. The test also covers 24, 30, 50, 59.94, 60, 75, 90, 120, 165 and 240 Hz, offscreen suspension, a 500 ms interruption and a final callback just before the end.

## Real display after the change

The [measured revision](https://github.com/bayleafwalker/phasepaint/tree/be51928c81f180542c58a967edc40d8d4d46de29/present) predates a follow-up change to manual water dragging. Run the following with the same encoded inputs. The paired comparison needs the repository history for the initial host. The scripts record digests of the measured modules, so the exact version of a host can be identified even when its controls change later.

```sh
node measure-display.mjs "$out/lock.mp4" "$out/encode.json" --hosts > "$out/hosts.json"
node measure-display.mjs "$out/lock.mp4" "$out/encode.json" --pair > "$out/pair.json"
```

[Talk and figure](hosts-3090.json) used the same display and driver. In this run the talk reached 1,233 presentations and 664 distinct 24 Hz positions. The figure reached 1,165 and 636. Both had p95 gaps around 90 ms. Short bursts of updates were interleaved with long stalls. The two runs averaged 116.87 and 116.77 W across the board. Group CPU statistics were unavailable for this run.

[Paired playback](pair-3090.json) ran the original and updated talk in one browser in both orders. We also sampled the process group's Linux cgroup v2 CPU counters. Across all its tasks the quota allowed 120 ms of CPU time per 100 ms of elapsed time. The final column counts periods in which the group hit this limit. Other work in the group contributes to both usage and throttling. The counter cannot attribute every gap to a cause.

| Mode | Slots observed | Surface presentations | Median / p95 gap (ms) | Mean power (W) | Throttled periods |
| --- | ---: | ---: | ---: | ---: | ---: |
| Still, 10 s | 0 | 0 | — | 116.10 | 11 / 100 |
| Original | 813 | 1,611 | 20.86 / 20.90 | 118.17 | 75 / 340 |
| Updated | 809 | 1,992 | 13.91 / 20.89 | 118.46 | 162 / 340 |
| Updated | 776 | 1,703 | 13.91 / 69.54 | 118.47 | 337 / 340 |
| Original | 669 | 1,034 | 13.91 / 90.41 | 117.43 | 340 / 340 |
| Still, 10 s | 0 | 0 | — | 116.41 | 48 / 100 |

The first updated pass reached 58.6 surface presentations per second. It still missed seven 24 Hz intervals. The second updated pass fell to 50.1 presentations per second. The observed change in scheduling is consistent with the controlled test. The differing CPU pressure prevents a clean estimate of speedup or energy cost. Sustained tests on a dedicated host and measurements on mobile hardware with a hardware video decoder remain open.
