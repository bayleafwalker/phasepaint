# Phasepaint validation record · 29 December 2026

[Roadmap](../ROADMAP.md) · [Rebuild the workshop](../studio/WORKSHOP.md)

[Repeat the connected checks](../EVOLUTION.md#repeat-the-connected-checks)
or inspect the [machine results](evolution-results.json). The 44 stages cover 298 Node tests, 74 Python tests, 74 native
loader and CLI controls, the editors and the viewport on software and
hardware. Seven waterfall inputs cover Sunlight, Islands with daylight
margins, Islands with individual repair, Drift with duration repair
and Bridge with fitted shared paths, followed by Collar and Patch with local contacts. The comparison uses the two
Islands editions and checks that Sunlight is rejected as incompatible.
The separate [duration study](river/#how-long-does-a-bright-edge-last)
measures how often the contrast increases survive during playback.

Bridge opened with 127,529 painting bytes and 181,834 total response
body bytes in the local browser. See the [layout comparison](../blood-native/transport/COSTS.md)
for later seeks. The [path audit](../experiments/signals/falls_share.md)
covers the waterfall and a generated crossing. A second independent
camera shot is still needed. [Local contact edits](../experiments/signals/falls_contact.md)
kept all four current clocks. In the same check, Collar opened with
115,279 painting bytes and 169,584 total body bytes. The browser
comparison also checked both localized edits against Drift, including
the strongest increasing and decreasing edges, an invalid saved edge
and reopening the exact contact. The [bounded cache](../blood-native/transport/COSTS.md#revisiting-motion-under-pressure)
has independent tests for interrupted visits and eviction.

Separate checks covered the [meter sample](../studio/light/MEASUREMENT.md)
and a fresh [workshop](../studio/WORKSHOP.md) build. The workshop compared
588 sparse stage frames and 300 baked camera views and recovered the
saved shot. No optical measurements or artist preference scores were collected.

## What the measurements support

| Question | Observed result | Interpretation |
| --- | --- | --- |
| Can independent hosts reproduce the same picture and events? | [Four Blood programs](../experiments/applications/change/) matched the scene renderer and Wasm at 215,076 samples at 144 Hz and 12,220 independent phase cells. | Complete for the defined finite models. A transition bound depends on the driver. This does not certify flash safety. |
| Can a native host present on connected displays at their reported rates? | [Wayland feedback](display/) reached 143.78–143.79 and 59.95 presentations/s using frame callbacks. All 2,160 measured commits had feedback. | Pace from the callback. Waiting for the receipt first cost roughly half the cadence. The test used a small real surface, separate from the desktop SDL player. |
| Does waiting to choose the next phase help? | On DP-3 the delayed write was about 10 ms before presentation, compared with about 13.5 ms without the delay. Ready-to-presentation stayed around 13.5 ms. | The clock started later. This does not demonstrate a faster response to input. |
| What does movement cost? | [Night Mail](../experiments/limits/energy.json) on an RTX 3090 at 3440 × 1440 averaged 42.0 W paused, 52.6 W moving and 115.3 W at eight passes. Moving minus paused averaged 10.6 W with paired SD 3.3 W over six blocks. | A whole-board counter on an isolated virtual output includes compositor and background work. The native feedback test above used different hardware paths, scene sizes and presentation conditions. |
| Does the colour encoder hit the requested codes? | [44 million pixels](../studio/light/MEASUREMENT.md) verified after correcting an eight-code PQ blue error. | Encoding accuracy says nothing about light leaving a panel. |
| How far apart can unsynchronized paintings get? | [Two digital readers](../experiments/applications/hosts/matrix-results.json) matched at equal times. Within six samples of skew the maxima were 3, 65, 15 and 43 differing RGB pixels out of 1,024 on North Mole, Last Ferry, Reed Light and Glasswater. | The bound describes the selected matrix projection. Real oscillator drift and brightness were not measured. |
| Does the repair recover the artist’s motion? | [Four hidden-pin repairs](../experiments/predict/) matched native playback at 44 poses and wraps. Two disagreed with the concealed originals. | Inspect predicted pins at reversals and seams. Correct playback can still show the wrong gesture. |
| Does an edit transfer across footage? | [Three waterfall windows](../experiments/signals/REEL.md) showed lower motion error in the target rectangle without changing five control rectangles. All 288 native seeks matched. | One fixed camera and one shot. Keeping more motion increased the pack size. |

## Further checks from the integrated workshop

- [Glasswater](../studio/reveal/) has ten possible crossings at (80,43), eight on the exported grid. The scheduled solver preserves correlations between different clocks that share factors.
- [Texture uploads](viewport/UPLOAD.md) matched the fresh linear reference at every tested byte on an RTX 3090 and SwiftShader. Timings cover a specific pan and browser backend.
- [Progressive delivery](../blood-native/transport/VIEWER.md) includes the host, Wasm, program directory and initial motion. [Revision delivery](../blood-native/transport/DELIVERY.md) measures the separate case of a cached reader.
- [Workshop recovery](../studio/WORKSHOP.md) checks an artist archive after rebuilding camera assets. The two-tab event test separately exercises concurrent writes, reset and migration. Competing checkpoint writes preserve the first committed record and report a conflict to the other writer.

## Native playback under load

The [scripted desktop host](../blood-native/pacing.py) drove the Blood play loop at 12, 60, 144, 351 and 1,000 Hz. It checked the wait deadline, direct-seek frame checksum and every pixel retained across a jump. Last Ferry’s stalled 144 Hz journal matched continuous delivery byte for byte. Restoring the old expose reset in a temporary build failed the timing check.

Three paired runs of `PP_UPLOAD_REPORT=1 phasepaint --stress demo 144 145` used SDL software rendering on a private 1720 × 720, 144 Hz Weston headless output with Pixman. Both builds sampled elapsed time. The comparison build uploaded the entire texture after a jump. The retained build computed damage relative to the actual preceding sample. Run order was full then retained, retained then full, full then retained.

| Measure per 145 presentations | Full upload on jump | Retained on jump |
| --- | --- | --- |
| Transferred MB, decimal | 679.7, 617.5, 586.9 | 505.4, 521.4, 493.1 |
| Time over 144 intervals, seconds | 2.031, 2.035, 1.687 | 2.106, 2.504, 2.001 |

Median transfer fell 18%. Median elapsed time increased 3.7%. The two runs in a pair can select different poses under load. These measurements establish neither a throughput advantage nor physical display cadence. The final build reports skipped samples and repeated presentations separately. At a requested 1,000 Hz it reached sample 702 in 144 intervals with 558 skipped and zero repeated on this virtual host.

## Sleep through holds and redraw sparse motion

The following measurements compare the desktop player at `80b87fa` with
the new held-pose and scanline paths on the same workstation. They answer
different questions. The earlier full-upload comparison above used a
different baseline.

- **Idle work.** [The clock replay](../blood-native/holds.py) independently
  enumerated Last Ferry layer slots and event memberships over 2,305 samples
  at 144 Hz. Blood submitted 229 poses. The journal was byte-identical to
  continuous delivery. Static plates slept until input or an event, including
  a reversed, wrapping interval with a 3,072-sample gap. A temporary build
  that added one sample to the reverse deadline failed at the expected edge.
- **Process CPU time.** `python3 assurance/held_load.py OLD_PLAYER NEW_PLAYER`
  ran Last Ferry for eight seconds per trial on a private 1720 × 720 Weston
  output with SDL software rendering. Three pairs alternated order. CPU
  seconds were 8.676, 8.941, 9.560 before and 1.659, 1.668, 1.668 after.
  The median fell 81%. This includes startup and shutdown, excludes the
  compositor and measures neither energy nor physical display throughput.
  F3 and bounded stress runs deliberately sample held poses.
- **Composition.** [Three 384-sample runs](../blood-native/spans.py)
  per build reported median mean draw times of 604.075 → 10.996 µs for a
  32 × 24 strip crossing fixed ink on a 1720 × 720 plate, 965.473 → 730.645 µs
  for a dense transition and 1.660 → 1.013 µs for Last Ferry. These are
  draw-only means including held samples. Omitting the old footprint from
  the sparse compositor failed the stronger `--check` at tick 1.
- **Texture traffic.** [Fixed timestamps](../blood-native/upload_trace.py)
  remove the previous ambiguity about which poses were submitted.
  Across 385 poses the software planner reduced steady traffic from
  1,181,849,088 to 1,011,095,040 bytes and stalled traffic from
  1,300,108,800 to 1,080,694,272. In six alternating pairs the medians for
  planning and SDL updates were 27.85 → 24.24 ms and 27.98 → 22.99 ms.
  The new planner issued 3,585 and 4,257 calls versus 897 and 993.
  The coarser GPU estimate has passed the same pixel tests on a software
  surface. A hardware comparison remains open.

## Revision and transfer

[Loop desk](../experiments/signals/REEL.md) now opens a Blood capture
directly. The 96-pose workshop edit restored the selected ferry crossing
to zero change error and matched the reopened native export. It still
has measurable error on the water. A separate local camera excerpt also
reached zero change error within its selected rectangle. Neither test
establishes how viewers judge the movement.

[Correction transfer](../experiments/predict/) compared rankings on
56 concealed pins across eight synthetic rigs. Cross-rig choices increased
RMS error from 0.954 to 1.217 pixels. Limiting them to ties gave 1.018.
The editor keeps its original proposal selected and offers optional
comparison. No artist decisions were collected for that study.

## Independent evidence still needed

- **Display.** Pair absolute XYZ readings from a calibrated meter with the [patch kit](../studio/light/MEASUREMENT.md). The workstation colour service found no supported sensor. Physical input-to-light latency also needs a common time reference for the input and an optical measurement at the panel.
- **Power.** The graphics board counter was readable. Both exposed CPU energy files denied reads. A wall meter would also include power supply losses. Record the display on a separate channel if it is in scope.
- **Installation.** Capture paired RGB logs and independent timestamps from two physical nodes using the [matrix profile](../experiments/applications/hosts/). A simulated oscillator offset cannot establish a hardware drift distribution.
- **People.** The [review kit](../experiments/applications/tasks/STUDY.md) randomizes artist comparisons and counterbalances reader tasks. Practice runs exercise software only. Independent artist revision sessions, readers and real host deployments remain separate evidence. No participant responses or adoption figures were collected.

Keep instrument exports and consenting participants’ responses separate from the public source tree. Record the exact build, output profile, study revision and conditions before aggregating observations. Preserve estimates that disagree and investigate the cause before pooling different setups.
