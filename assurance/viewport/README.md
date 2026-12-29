# Native viewport measurements

[Build and run](../../blood-native/viewport/) · [Five trials](results.json) · [Verification script](check.py)

One-pixel diagonal panning across a held painting needed 1,499 writes
instead of 518,400. Median staging time fell from 50.09 to 3.29 µs
on a Ryzen 7 7800X3D. A moving sparse scene also benefited. The demo
spent much more time composing the full scene than copying the crop.
Dense animation and jumps used the ordinary crop in all measured frames.

| Workload | Draw µs | Whole crop µs | Retained µs | Writes vs whole | Full redraws / 192 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fixed hold | 0.05 | 49.26 | 0.15 | 0% | 0 |
| Diagonal pan, held painting | 0.05 | 50.09 | 3.29 | 0.29% | 0 |
| Diagonal pan, sparse and occluded | 11.81 | 50.45 | 6.34 | 1.99% | 0 |
| Diagonal pan, animated demo | 884.84 | 51.50 | 49.34 | 55.48% | 52 |
| Diagonal pan, dense alternating fill | 1,385.09 | 51.63 | 52.16 | 100% | 192 |
| Held painting, opposite corners | 0.05 | 49.71 | 48.08 | 100% | 192 |

Each trial used 16 warm-ups followed by 192 updates at 960 × 540.
Each sample composed the world once, then alternated which crop ran
first. Every reconstructed row was checked outside the timers. The
table gives medians of five trial medians under shared system load.
Paired differences in the JSON are computed before taking each median.
Both buffers are hot, and the check itself touches both between samples.
Small differences on the two full-copy paths are sensitive to noise.
Draw time on holds includes clearing the damage masks. This comparison
isolates the additional CPU work of a host staging a viewport. A sleeping
player with no input would skip the fixed hold entirely. No physical
refresh, GPU timing or desktop speedup is inferred.

## What was checked

* 79 crops unpacked from the circular stream matched independent full
  `--seek` renders byte for byte. Inputs include actual QFP1, QFP2 and
  LFB1 packs, synthetic sparse and dense plates, reverse motion, edge
  crops, wrap, repeated samples and the largest supported tick.
* Another 504 deterministic random steps checked the in-process linear
  baseline over nine sizes from 1 × 1 through 1720 × 720. A longer walk
  through the moving foreground crossed both circular seams.
* Eleven malformed plans returned status 2 without frames, including a
  valid first position followed by an invalid one. A stale damage mask
  and a one-channel mutation each produced the intended mismatch.
* The benchmark explicitly checks zero writes during holds, the
  diagonal union area on every held pan and full fallback on dense
  fill and jumps. The sparse fixture has two layers moving in opposite
  directions behind a stationary foreground. The dense fixture changes
  every pixel by alternating one opaque layer with the background.
