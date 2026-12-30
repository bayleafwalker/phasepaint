# The canal lock as a show and a video

From the repository root with Node 24, the project dependencies, a local
Chromium, FFmpeg with libx264 and ffprobe, run

```sh
CHROME="$(command -v chromium)" node present/measure-video.mjs
```

The benchmark reads [the lock](examples/lock.json) and [the SVG reader](show.mjs)
from disk. Headless Chromium draws just the 1200 × 600 stage, including SVG
labels. It hides browser chrome and adds no player interface, headings, captions
or speaker notes. The JSON byte count still includes presentation metadata.
Both clocks advance together from zero at times `1000 × i / 24` ms for
`i = 0…815`. This is a linear 34-second walkthrough with no pauses or seeks.

Each PNG screenshot streams to FFmpeg on stdin. The H.264 encode uses
libx264, medium preset, CRF 18, two encoder threads, 8-bit 4:2:0 and an MP4
container with no audio. The script checks resolution, frame count, pixel
format and frame rate with ffprobe. It keeps six reference frames in memory
and removes the temporary MP4 on exit. To keep the verified video for
a [physical playback comparison](DISPLAY.md), supply a new destination
path as the first argument. The report includes its SHA-256 digest.

## Measurements

The show and reader are compressed separately with Node gzip level 9.
The MP4 byte count includes the container. Transport headers, fonts, the
browser engine and installed video decoder are outside the counts.

| File | Bytes | Gzip bytes |
| --- | ---: | ---: |
| lock.json | 63,883 | 18,922 |
| show.mjs | 11,232 | 4,263 |
| Show and reader | 75,115 | 23,185 |
| Complete article figure HTML | 82,544 | 26,796 |
| Complete presentation HTML | 101,295 | 32,808 |
| H.264 MP4 | 2,088,431 | — |

The two HTML rows each include the whole reader, scene, styling and
interactive controls in a single file with speaker notes removed. Rebuild
them using `node present/pack.mjs`. For this walkthrough the MP4 was
63.7 times the size of the gzipped presentation, 77.9 times the gzipped
article figure or 20.6 times the uncompressed presentation on disk.

The viewer can still turn off labels, change the speed and drag the water
level. It draws reusable shapes at playback time. Video fixes the fonts and appearance at capture time and works
in ordinary players. Other scenes, raster assets, codecs and quality
targets can change the result. File sizes alone say nothing about energy
use, smoothness or legibility.

## Image checks

FFmpeg decoded the frame nearest each cue midpoint to RGB24. For each
frame the script compares all RGB channels with the original PNG using
`10 log10(255² / mean squared error)`. This includes colour conversion
and chroma subsampling. It samples six instants and does not measure
motion quality or establish perceptual equivalence.

| Cue | Frame (zero-based) | RGB PSNR (dB) |
| --- | ---: | ---: |
| enter | 66 | 33.78 |
| seal | 168 | 33.99 |
| fill | 295 | 33.70 |
| open | 425 | 34.23 |
| leave | 530 | 34.66 |
| reset | 707 | 34.11 |

Linux, Node 24.22.2, Chromium 159.0.8154.112 with GPU disabled, FFmpeg
9.1. The process was limited to three logical CPUs via `taskset -c 10-12`.
The script reports SHA-256 for both inputs. Rerun after changing either
file. Local fonts and encoder versions also affect the output.

- lock.json — `b2de0a48d30c9eca990d41759e2fa8a95bb260f0ae7a5cc723b6de36245cec5e`
- show.mjs — `47aedb39949ba5749b92dccd0e3380cf06c66d887e2c190c3bff52624e8fd53d`
