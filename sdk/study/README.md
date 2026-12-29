# The Last Crossing

A two-minute camera and lighting score over The Night Mail. Dusk deepens as the camera travels from the harbour into an upstairs room. The cut to a single carriage runs from second 90 to 99. The train's underlying 24-second trip repeats, while the framing and light span the whole 120 seconds. The score closes on the opening view. The panorama uses a reviewed shader that ships with the host.

The [paired UHD study](MINUTE.md) applies a separate one-minute protocol to the forest and hearth with native-vs-video eye review, hardware checks and early exits.

## Same shots, four deliveries

Local Chromium 159, one cold concurrent run, 3,440 × 1,440 at 12 authored frames/s. The four pages shared the machine. Cumulative response body bytes include page code and player buffering. These are Chromium data events, excluding headers, with no network shaping. [Run records](results.json) include request counts and playback positions.

| Delivery | 5 s | 15 s | 30 s | 120 s | First frame / motion, ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Scene and player | 62,616 | 62,616 | 62,616 | 62,616 | 1082 / 1244 |
| Progressive H.264 | 24,445,339 | 41,222,555 | 57,999,771 | 150,473,267 | 258 / 407 |
| Progressive AV1 | 16,777,626 | 30,409,114 | 40,894,874 | 97,053,822 | 284 / 426 |
| Two-rendition HLS | 44,782,003 | 67,186,151 | 82,126,135 | 151,640,827 | 306 / 450 |

The smaller scene started later in this run. Chromium used SwiftShader and software video decoders. Scene marks count draw submissions and video marks use video frame callbacks. Neither measures light reaching a display. At 120 seconds the scene was at 118.33 seconds and the videos near 119.8. The runtime can change size between revisions.

The encoder consumed all 1,440 native EGL frames. The H.264 file took 150,472,856 bytes and AV1 took 97,053,412. Mean FFmpeg SSIM against the same 4:2:0 reference was 0.94950 and 0.94528 respectively. HLS stores both 3,440 and 1,720 wide encodes in 190,294,442 bytes including manifests. These settings give two quality points. No inference about equal perceived quality, arbitrary footage compression or artistic preference follows.

## Power and limits

A separate path used RTX 3090 NVML board energy, sampling roughly the last six seconds of each eight-second block in forward and reverse order. Idle measured 36.76 and 36.88 W, headless EGL 66.33 and 62.80 W, H.264 CUVID 112.59 and 112.54 W, AV1 CUVID 113.90 and 114.32 W. The board was shared during the browser run. The video process decodes to device surfaces and the native process synchronizes each draw. These paths differ in scheduling, power states and buffering. No display, whole-system battery measurement or mobile device was involved. Repeat in isolation with matched presentation, a full day of authored activity and independent viewer review before making energy or preference claims.

## Reproduce from the repository root

Use Node 24, Chromium with Playwright, EGL/GLES3, Python 3 and FFmpeg with x264 and SVT-AV1. Set CHROME to Chromium and HLS_PLAYER to the local hls.js 1.6.13 dist/hls.min.js. The board command also requires a single NVIDIA GPU with NVML, CUDA and CUVID.

```sh
sdk/spatial/build.sh
export PP_EGL_DEVICE=0
node sdk/study/check.mjs
node sdk/study/build.mjs /tmp/crossing
python3 sdk/study/master.py /tmp/renditions
python3 sdk/study/quality.py /tmp/renditions
node sdk/study/browser.mjs /tmp/renditions 120
python3 sdk/study/board.py /tmp/renditions
```

Serve /tmp/crossing as a static directory to play only the interactive work. The native CLI accepts six unsigned decimal fields per row in sequence mode, in order sample, left, top, width, height and dusk (0–65535). It emits tightly packed top-down RGBA. Sync mode emits one acknowledgement byte after each completed draw.
