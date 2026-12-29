# Two minutes of evidence

Use one minute each from The Cobalt Hour and After the Rain. Hold the source, crop, colour conversion and sample positions fixed. Vary only the rendition for each comparison. The artistic question is whether viewers would choose the result. Objective scores, delivery bytes and decoder behaviour answer different questions.

These are local research materials. Keep the two source credits with their derivatives. Keep both review sets, encodes and original plate directories local. The forest has separate Pixabay terms. The fireplace is adapted from Fastily's work under CC BY-SA 4.0.

## Reproduction

From the repository root, set COVERAGE to a directory containing complete coalglow and rainlight builds, including each site's CREDIT.txt. Set OUT to a separate declared scratch set with room for masters, renditions, scores and raw clips. Set SITES to a directory containing direct-coalglow/site and direct-rainlight/site, each a copy of the corresponding static site with the current direct tiles player. Set CHROME to Chromium. The scripts use Node 24, Playwright, Python 3.11+, FFmpeg with libx264, libsvtav1, libvpx, SSIM and XPSNR, and ffprobe. Hardware verification additionally uses CUDA hardware decoding, hwdownload and nvidia-smi on a single NVIDIA GPU.

```sh
sh sdk/native/check.sh
sh sdk/tiles/build.sh
python3 -B -m unittest discover -s sdk/study -p test_minute.py
python3 -B sdk/study/minute.py "$COVERAGE" "$OUT" > "$OUT/encode.log" 2>&1
python3 -B sdk/study/verify_minute.py "$OUT"
python3 -B sdk/study/visits.py "$SITES" "$OUT"
python3 -B sdk/study/report_minute.py "$COVERAGE" "$OUT" > "$OUT/report.json"
```

For a machine without CUDA use `score_minute.py "$OUT"` instead of verify_minute.py and keep hardware coverage open. The encoder can resume from matching reports. The verifier and visitor accept `--follow` while a local encoder is active, polling the completed artifact records. Use a time limit and check that the producer is still running. The visitor accepts `--resume` for existing visits. Use `report_minute.py "$COVERAGE" "$OUT" --partial` during work. The strict report fails on any missing technical control. Neither mode certifies artistic quality or energy use.

### Inputs, conversion and alignment

The native Blood player renders 3,600 RGBA frames per print including the original forest floor. FFmpeg transforms those into limited-range BT.709 8-bit YUV420 using bicubic scaling and explicit setparams tags. The first run with only codec options omitted transfer and primaries metadata and failed validation. The lossless QP0 intermediate preserves the YUV samples. It has already discarded chroma resolution. All delivery encodes read this intermediate.

| Encoder | Mode | CRF values |
| --- | --- | --- |
| libx264 | medium | 20, 26 |
| libsvtav1 | preset 8 | 30, 39 |
| libvpx-vp9 | good, cpu-used 4, unconstrained bitrate | 28, 37 |

All three request a maximum keyframe interval of 240. MP4 uses fast start and VP9 uses WebM. The validator checks one silent 3840 × 2160 video stream, its colour tags and 3,600 timestamped packets. Timestamps must agree with the 60 Hz grid within 0.51 ms to accommodate WebM millisecond rounding. Quality filters then use display order and an exact common timebase, stop at the shorter input and require 3,600 results. SSIM is compared across planes. XPSNR reports the middle frame score per plane after sorting and the fifth percentile of luma. Seam SSIM covers the last and first samples separately. Blinded clips cross the seam itself.

For hardware checks, FFmpeg must produce CUDA frames that hwdownload can transfer to NV12. A forced software input fails this filter. A separate software decode converts to the same NV12 layout. Compare every frame digest and require the complete count. These times include checksums, transfer or conversion. They do not measure display presentation. A GPU-capable FFmpeg build does not imply hardware decoding in Chromium.

### Browser visits

Run one fresh context per delivery at 1200 × 844 on loopback with caching disabled, no HTTP compression and no connection shaping. Serve the same poster with the direct print and each video. The server supports single byte ranges. Network data events count response body bytes, including buffering and repeated requests. Packet sums use presentation timestamps, so they can be far smaller than five seconds of actual cold traffic. On a constrained connection or with another buffering policy, the answer can change.

The player records the first observed frame and first advancing sample via animation callbacks. The video page uses video frame callbacks. Neither measures light leaving a display. Keep decoder identity, dropped frames, position, request count and observed bytes at 5, 15, 30 and 60 seconds with every trial. Re-run in isolation before using timings for comparative performance claims.

## Blinded eye review

```sh
python3 -B sdk/study/pairs.py "$COVERAGE" "$OUT" --seed 76429 --destination "$OUT/review"
node sdk/study/check-pairs.mjs "$OUT/review/pairs"
python3 -m http.server 4877 --bind 127.0.0.1 --directory "$OUT/review/pairs"
```

Each complete set contains 40 comparisons. Each painting contributes three detailed locations for each of six renditions plus a native-vs-conversion control and an identical pair. For a partial set add `--ready` and choose a fresh destination. Serve only the pairs directory. The private key and raw reference copies are one level above it. The page hides the assignment and anonymous URLs carry equal-sized clips. This is a blinded viewing exercise, with no attempt to prevent a determined reviewer inspecting the assets.

A and B use the same frame index for every draw. Each clip holds sixty uncompressed 480 × 270 RGBA crops. One side comes directly from Blood. The other is decoded to RGB with BT.709 conversion, with every requested video timestamp checked. Distant regions can be compared without another lossy encode. The player pauses with reduced motion, supports single-frame stepping and records the number of distinct frames observed. A skipped frame can still be inspected manually. At completion save the ballot locally and decode it with the matching private key.

```sh
python3 -B sdk/study/review.py "$OUT/review/pair-key.json" "$BALLOT"
```

Keep distinct the responses for no visible difference and visible difference without a preference. Preserve both controls. Automated browser tests exercise the buttons and verify pixels. They are never human votes. These clips target details. A separate whole-picture viewing is needed to judge a full landscape or a long dwell.

## Observations from the H.264 CRF 20 runs

One local visit per path in Chromium 159, with other encoding, validation and playback tasks active. The direct host used the current tile player, a 4K backing surface and the same poster as its corresponding video. These are decimal MB of observed response bodies, including the page, requests made ahead of playback and repeated ranges. All observations refer to ordinary minute prints. The three-hour burn has different content.

| Work and delivery | First observed motion | 5 s | 15 s | 30 s | 60 s |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rain, Phasepaint | 1,994 ms | 16.78 | 16.78 | 16.78 | 16.78 |
| Rain, H.264 | 209 ms | 71.55 | 113.30 | 174.31 | 225.96 |
| Fire, Phasepaint | 888 ms | 12.01 | 12.01 | 12.01 | 12.01 |
| Fire, H.264 | 201 ms | 25.25 | 37.83 | 63.00 | 81.99 |

FFmpeg 9.1 produced 220,404,829 bytes of rain and 81,904,685 bytes of fire. The first five seconds of video packets accounted for 19,559,594 and 7,193,579 bytes respectively. Chromium requested the fire in three requests including the page and poster. The rain used seven. Both videos used FFmpegVideoDecoder with platform decoding reported false. The local browser dropped 88 rain frames and 58 fire frames by the 60-second observation. Direct playback exposed 2,970 and 2,378 distinct sample positions respectively at the observer. Those counts cannot be equated to hardware presentation.

For the fire the 3,600 frame SSIM mean was 0.994920, with a minimum of 0.993269 at zero-based frame 223. Median luma XPSNR was 44.92 dB and its fifth percentile was 43.71 dB. These scores compare video with the converted reference. They do not measure chroma loss from the painting, viewer preference or the behaviour of other codec settings.

For the rain the full-minute mean SSIM was 0.985592, reaching 0.982349 at frame 239. Median luma XPSNR was 41.01 dB and its fifth percentile was 40.33 dB. Both CRF 20 H.264 files gave 3,600 matching NV12 frame checksums apiece between RTX 3090 hardware decode and FFmpeg software decode. This checks decoding of the same encoded stream. It says nothing about display energy or whether the viewer prefers that encoding.

## Short visits and packet budgets

The report adds a `delivery` object to each rendition. `first_packet_over_print_frame` is the first zero-based video sample for which cumulative packet bytes in presentation order strictly exceed the direct painting's 60-second response-body count. Divide the frame number by 60 for the packet's presentation time. The value stays null if the whole minute fits. A decoder can need future packets to decode an earlier frame. This budget comparison cannot tell us when a browser actually requested those bytes.

The four `checkpoints` keep packet counts beside both observed cold visits. Signed deltas subtract the painting from the video. A negative `first_motion_delta_ms` means the video callback observed motion earlier. A positive `body_delta_bytes` means the video visit received more bytes by that checkpoint. Missing video visits leave those deltas null. The report checks both visits used the same browser build and poster. It rejects mislabelled encoder options and inconsistent playback counters.

These single local runs show why the distinction matters. In five seconds of fire, every tested video below contains fewer packet bytes than the 12.01 MB painting visit. Chromium had already downloaded more for each video by five seconds. The arrival order could differ on a slower connection.

| Print | Rendition | First packet over budget, frame | Video packets before 5 s | Video visit by 5 s | Print visit by 5 s |
| --- | --- | ---: | ---: | ---: | ---: |
| Fire | H.264 CRF 20 | 508 | 7.19 MB | 25.25 MB | 12.01 MB |
| Fire | AV1 CRF 30 | 369 | 9.93 MB | 32.72 MB | 12.01 MB |
| Fire | VP9 CRF 28 | 422 | 8.83 MB | 29.25 MB | 12.01 MB |
| Rain | H.264 CRF 20 | 248 | 19.56 MB | 71.55 MB | 16.78 MB |
| Rain | AV1 CRF 30 | 143 | 34.03 MB | 100.91 MB | 16.78 MB |

Sizes are decimal MB. Settings across encoders do not imply equal visual quality. This is a partial set of the planned twelve comparisons.

## Three codecs on the same minute

The first complete setting for each codec has a 3,600-frame score, hardware and software decoder comparison and local cold visit for each painting. MB below are decimal. The last column gives the observed head start of video over the corresponding original minute painting. The complete files, packet sizes through five seconds and actual response bodies in five seconds answer different questions.

| Print | Codec and CRF | File MB | 5 s packets MB | 5 s bodies MB | Mean SSIM | Video motion earlier by ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Fire | H.264 20 | 81.90 | 7.19 | 25.25 | 0.994920 | 687 |
| Fire | AV1 30 | 108.96 | 9.93 | 32.72 | 0.994675 | 498 |
| Fire | VP9 28 | 101.07 | 8.83 | 29.25 | 0.994765 | 720 |
| Rain | H.264 20 | 220.40 | 19.56 | 71.55 | 0.985592 | 1,785 |
| Rain | AV1 30 | 383.14 | 34.03 | 100.91 | 0.979062 | 1,547 |
| Rain | VP9 28 | 352.45 | 30.88 | 98.82 | 0.985871 | 1,801 |

The fire painting delivered 12.01 MB by five seconds and rain delivered 16.78 MB. For fire, each video's first five seconds of packets cost less than the painting, but all three local Chromium visits fetched more by then. Buffering and network conditions matter. Across the six files the hardware and software NV12 checksums agreed at all 21,600 frames. That compares two decodes of each encoded file. The browser visits use their own decoder paths. The selected presets and CRFs have different tradeoffs, and no blind preferences or energy measurements enter this table. It cannot rank codecs at equal perceived quality.

### Second settings and blind review

All twelve files and all cold visits completed. These additional settings
use the same source, visit method and units as the table above. Packet
totals follow presentation time, whereas bodies include browser buffering.

| Print | Codec and CRF | File MB | 5 s packets MB | 5 s bodies MB | Video motion earlier by ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Fire | H.264 26 | 42.95 | 3.79 | 12.67 | 569 |
| Fire | AV1 39 | 50.42 | 4.67 | 16.01 | 526 |
| Fire | VP9 37 | 55.71 | 4.88 | 16.53 | 563 |
| Rain | H.264 26 | 115.78 | 10.25 | 34.85 | 1,685 |
| Rain | AV1 39 | 157.16 | 14.30 | 54.31 | 1,577 |
| Rain | VP9 37 | 205.85 | 18.00 | 62.57 | 1,826 |

At these settings two forest encodes also have fewer bytes in their first
five seconds of packets than the forest painting. The local browser still
requested more body bytes in each case. Reader network conditions and
buffering policy can change the result.

The full local review set (seed 76429, run `55c93432b42623a1`) contains
36 candidate excerpts, two conversion controls and two identical pairs.
The browser matched the second frame of both sides in all 40 trials and
exercised stepping, playback, missing media and export. These synthetic
actions supply no human scores. Serve only the pairs directory on loopback.

## Complete technical matrix

The [local measurement record](minute-results.json) contains all 12 encodes,
12 scores, 12 decoder comparisons and 14 cold visits. The final report
rechecked the media identities, packet sizes, reference settings and frame
scores against the logs. All 43,200 decoded NV12 frames from the RTX 3090
matched their software counterpart. This compares two decoders reading the
same lossy video. It says nothing about fidelity to the source by itself.

| Print | Codec and CRF | Mean SSIM | Median luma XPSNR (dB) |
| --- | --- | ---: | ---: |
| Fire | H.264 20 | 0.994920 | 44.92 |
| Fire | H.264 26 | 0.987619 | 40.02 |
| Fire | AV1 30 | 0.994675 | 44.26 |
| Fire | AV1 39 | 0.990365 | 41.05 |
| Fire | VP9 28 | 0.994765 | 43.66 |
| Fire | VP9 37 | 0.988975 | 39.99 |
| Rain | H.264 20 | 0.985592 | 41.01 |
| Rain | H.264 26 | 0.971479 | 36.67 |
| Rain | AV1 30 | 0.979062 | 36.84 |
| Rain | AV1 39 | 0.971336 | 34.78 |
| Rain | VP9 28 | 0.985871 | 40.77 |
| Rain | VP9 37 | 0.975669 | 37.38 |

The forest lost more measured detail than fire at each corresponding
setting. Review canopy texture and moving drops separately before trying
to match perceived quality. The browser reported FFmpegVideoDecoder,
Dav1dVideoDecoder and VpxVideoDecoder. The separate CUDA check downloaded
every frame for verification. Neither experiment measures energy during
hardware-accelerated browser presentation.
