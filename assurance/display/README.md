# Native Blood on connected Wayland displays

[Results](results.json) · [Probe](probe.py) · [Paired GPU energy](../../experiments/limits/)

On 29 December 2026 the native Blood phase stream drove a small Last Ferry
surface on two connected workstation outputs. The host writes a scripted
phase vector, reads a 160 × 80 RGBA crop from the player, swaps red and blue
and commits a fresh shared memory buffer. The Wayland presentation protocol
supplies the timestamp and identifies the output. This isolates a delivery
path that can be used without the browser or a GPU API in the player.

**Use frame callbacks for pacing.** Waiting for presentation feedback before
sending the next frame roughly halved the rate on both displays. Collect
feedback asynchronously for measurement. This is a result for the probe's
host loop. The desktop SDL player has its own timing path.

| Output | Pacing | Reported presentations/s | Median phase write to presentation, ms | Median ready to presentation, ms |
| --- | --- | ---: | ---: | ---: |
| DP-3 | Wait for feedback | 71.59–71.90 | 13.44–13.58 | 13.44–13.58 |
| DP-3 | Frame callback | 143.78–143.79 | 13.33–13.51 | 13.34–13.51 |
| DP-3 | Callback + half a refresh | 143.79–143.80 | 9.97–10.05 | 13.51–13.58 |
| HDMI-A-1 | Wait for feedback | 29.98 | 32.86–32.97 | 32.86–32.98 |
| HDMI-A-1 | Frame callback | 59.95 | 32.90–32.93 | 32.90–32.94 |
| HDMI-A-1 | Callback + half a refresh | 59.94–59.95 | 24.43–24.51 | 32.85–32.92 |

Each range spans three runs. The first mode rotated across repeats. Each
run drops 12 warm-up frames and measures 120 commitments. All 2,160
measured frames received presentation feedback with no discards. Rates
in the table use the intervals between presented updates. The JSON also
counts the full attempted window from the first ready time through the
last receipt, including edge discards. That gives 142.53–142.62/s on DP-3
with frame callbacks. Native round-trip medians there were 0.057–0.068 ms
including pipes, scheduling and 51,200 bytes of output.

Ready means the host can start the next update. Deferring the write by half
a refresh changes the starting point of the shorter interval. That explains
the apparent latency gain. There was no corresponding ready-to-presentation
gain. No input device, physical gesture or optical sensor was involved.

Both outputs reported flags 5 (vsync and hardware completion) and zero
sequence numbers. Hardware clock timestamps were not flagged. The measure
cannot localize physical scanout or determine panel response time. The
window occupies 160 × 80 logical units, so this is also a different workload
from the full-screen [Night Mail measurement](../../experiments/limits/).

## Reproduce

Use Python 3 on little-endian Linux, with Wayland layer shell v1, output v4,
shared memory and presentation time on the monotonic clock. The list command
does not create a surface. The comparison briefly places a small
input-transparent painting at the upper right of each specified output.
It requests no keyboard or pointer input, reads no screen content and
makes no changes to display settings. Substitute the listed output names.

```sh
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
cd assurance/display
python3 -m unittest -v
python3 probe.py
python3 compare.py DP-3 HDMI-A-1 > /tmp/phasepaint-display.json
```

The phase sequence intentionally advances the crossing, current and wind
by different fractions per update. It exercises changes independently of
the timeline. The comparison records hashes of the program and pack. It
rejects missing samples, mismatched outputs and impossible timestamps.
No universal frame-rate target or latency bound is assumed.
