# Phasepaint validation record · 29 December 2026

[Roadmap](../ROADMAP.md) · [Rebuild the workshop](../studio/WORKSHOP.md)

## What the measurements support

| Question | Observed result | Interpretation |
| --- | --- | --- |
| Can independent hosts reproduce the same picture and events? | [Three Blood programs](../experiments/applications/change/) matched the scene renderer and Wasm at 209,892 samples at 144 Hz and 7,036 independent phase cells. | Complete for the defined finite models. A transition bound depends on the driver. This does not certify flash safety. |
| Can a native host present on connected displays at their reported rates? | [Wayland feedback](display/) reached 143.78–143.79 and 59.95 presentations/s using frame callbacks. All 2,160 measured commits had feedback. | Pace from the callback. Waiting for the receipt first cost roughly half the cadence. The test used a small real surface, separate from the desktop SDL player. |
| Does waiting to choose the next phase help? | On DP-3 the delayed write was about 10 ms before presentation, compared with about 13.5 ms without the delay. Ready-to-presentation stayed around 13.5 ms. | The clock started later. This does not demonstrate a faster response to input. |
| What does movement cost? | [Night Mail](../experiments/limits/energy.json) on an RTX 3090 at 3440 × 1440 averaged 42.0 W paused, 52.6 W moving and 115.3 W at eight passes. Moving minus paused averaged 10.6 W with paired SD 3.3 W over six blocks. | A whole-board counter on an isolated virtual output includes compositor and background work. The native feedback test above used different hardware paths, scene sizes and presentation conditions. |
| Does the colour encoder hit the requested codes? | [44 million pixels](../studio/light/MEASUREMENT.md) verified after correcting an eight-code PQ blue error. | Encoding accuracy says nothing about light leaving a panel. |
| How far apart can unsynchronized paintings get? | [Two digital readers](../experiments/applications/hosts/matrix-results.json) matched at equal times. Within six samples of skew the maxima were 3, 65 and 15 differing RGB pixels out of 1,024 on North Mole, Last Ferry and Reed Light. | The bound describes the selected matrix projection. Real oscillator drift and brightness were not measured. |
| Does the repair recover the artist’s motion? | [Four hidden-pin repairs](../experiments/predict/) matched native playback at 44 poses and wraps. Two disagreed with the concealed originals. | Inspect predicted pins at reversals and seams. Correct playback can still show the wrong gesture. |
| Does an edit transfer across footage? | [Three waterfall windows](../experiments/signals/REEL.md) showed lower motion error in the target rectangle without changing five control rectangles. All 288 native seeks matched. | One fixed camera and one shot. Keeping more motion increased the pack size. |

## Independent evidence still needed

- **Display.** Pair absolute XYZ readings from a calibrated meter with the [patch kit](../studio/light/MEASUREMENT.md). The workstation colour service found no supported sensor. Physical input-to-light latency also needs a common time reference for the input and an optical measurement at the panel.
- **Power.** The graphics board counter was readable. Both exposed CPU energy files denied reads. A wall meter would also include power supply losses. Record the display on a separate channel if it is in scope.
- **Installation.** Capture paired RGB logs and independent timestamps from two physical nodes using the [matrix profile](../experiments/applications/hosts/). A simulated oscillator offset cannot establish a hardware drift distribution.
- **People.** The [review kit](../experiments/applications/tasks/STUDY.md) randomizes artist comparisons and counterbalances reader tasks. Practice runs exercise software only. Independent artist revision sessions, readers and real host deployments remain separate evidence. No participant responses or adoption figures were collected.

Keep instrument exports and consenting participants’ responses separate from the public source tree. Record the exact build, output profile, study revision and conditions before aggregating observations. Preserve estimates that disagree and investigate the cause before pooling different setups.
