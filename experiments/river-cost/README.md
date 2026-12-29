# A short video loop or River hours?

Use this benchmark to price a **fixed cut** of a [River hours painting](../../studio/current/). The cheapest practical download here was H.264 in 4:2:0. For exact colours and independent control of each current the Blood pack was smaller than our lossless video and used less CPU in the tested software pipeline.

## Reproduce locally

Build either edition in the River hours guide. Keep the local demo.qfp.gz and all source imagery outside this repository. Use Python 3.10+ with NumPy and FFmpeg with libx264 and libx264rgb. From the repository root run

```sh
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
python3 experiments/river-cost/test_measure.py
python3 experiments/river-cost/measure.py "$single" --seconds 4
python3 experiments/river-cost/measure.py "$braided" --seconds 12
```

Set `single` and `braided` to directories containing the compressed one-passage and three-passage packs. The script creates silent MP4 files in a temporary directory, removes them on normal exit and prints JSON with timings, sizes, quality and file identities. No source footage is needed.

## Method

* Take 48 or 144 opaque 320 × 180 frames straight from the native Blood stream at 12 Hz. Sample at ceil(1000 × frame / 12) milliseconds, seed 71, strength 60, captured light. The four-second cut is within the driver's five-second lead-in. These durations approximate one turn of each current. Neither is an exact joint period.
* Encode those same frames once with the x264 medium preset, one encoder thread. Compare MP4 with libx264rgb CRF 0 to libx264 CRF 20 in YUV 4:2:0. Require exact RGBA recovery from RGB, measure RGB reconstruction error on the practical encode and check that each decoder returns precisely the same sequence on a second lap. Blood seeks to zero on the same boundaries.
* Run 1,440 frames per process, equivalent to two minutes without pacing. Loop the one video file with FFmpeg's stream_loop. Send both RGBA8 streams to /dev/null. Use software decoding and one FFmpeg codec and filter thread each. The YUV row skips conversion and emits fewer bytes. It is an alternative video path for displays accepting YUV.
* Warm each path once, then interleave seven rounds in seeded shuffled order. Measure child user plus system CPU with getrusage and elapsed time with perf_counter. Include startup, loading, seeking on wraps, conversion and raw output. Exclude generation, encoding, checks and input schedule preparation. Separate continuous Blood runs advance time for the whole two minutes, with either captured light or a full 120-second day. Only the looping runs replay the same frames.

## Local measurements

One locked-off waterfall, balanced five-current editions, Ryzen 7 7800X3D, Linux x86-64, FFmpeg 9.0.2. Median CPU microseconds per output frame. Storage counts the compressed pack or the entire MP4 once. A video loop costs the same bytes however long it plays.

| Path | 4 s bytes | 4 s CPU µs | 12 s bytes | 12 s CPU µs |
| --- | ---: | ---: | ---: | ---: |
| Blood loop | 344,972 | 232 | 941,236 | 248 |
| RGB lossless H.264 | 1,315,550 | 2,243 | 3,845,510 | 2,174 |
| YUV 4:2:0 H.264 to RGBA | 227,706 | 492 | 650,605 | 479 |
| Same video to YUV | same | 457 | same | 465 |
| Blood continuous | same pack | 229 | same pack | 247 |
| Blood continuous with daylight | same pack | 276 | same pack | 290 |

Practical video RGB RMSE was 4.014 and 4.015 levels out of 255 respectively, with peak channel errors of 53 and 59. Static areas dilute that average. Lossless video matched every byte. The original short cuts changed by 17.77 and 19.35 RGB RMS levels across the wrap versus median interior steps of 18.38 and 18.45. This tests jump size only. A repeated crest can be recognizable even when the join is quiet.

## How edits change the decision

For a fixed view, a cached decoded loop can even trade memory for almost no repeat decoding. At this size an RGBA cache takes 11,059,200 or 33,177,600 bytes. Hardware video, browser composition, display pacing, power, live deadlines and scaling need separate measurements. FFmpeg and Blood have different process and output overhead. CPU time here describes these commands under substantial concurrent load. The benchmark excludes player code and compares against an already quantized painting, so it cannot establish fidelity or size against the original camera clip.

Cropping, zooming, tinting or changing the speed of the whole frame can reuse one video file. Changing the relative timing of overlapping currents requires separate masks and layers or new baked frames. Two separately stored practical cuts of similar size would already exceed one pack in both examples, assuming no shared bytes. That comparison applies when delivering both variants to one client. Sending just one chosen cut still costs one download. The pack carries the independent clocks and can serve many seeds and day lengths. New water shapes, a changed camera angle or new source detail still require new artwork.
