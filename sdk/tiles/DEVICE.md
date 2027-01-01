# Measure a reading visit

This local harness uses the actual Kotona reading module, worker, posters,
Blood decoder and both sets of nine 320 × 180 tiles. It recreates the
inline 960 × 540 paintings in a controlled scrolling page. Bring the
trusted site's public directory, including its original credits. The
artwork and site modules stay in their respective projects.

## On a phone

Run from the Phasepaint root. The server binds to loopback only. With
an already configured Android device, map the same port over USB.

```sh
node sdk/tiles/device.mjs ../kotona.app/public 8769
```

In another terminal, for Android with ADB available, run
`adb reverse tcp:8769 tcp:8769`. Open the exact printed URL in the
device browser. The random path is specific to this launch. For other
devices, use a tunnel that exposes the workstation port on the device's
127.0.0.1 at the same port.

1. Choose a hold time for each of the four visits. The short option
   checks the route. One or two minutes lets a power trace cover complete
   painting cycles. Keep the screen awake. Tap **Start with motion**.
   This opts into both movement and automated scrolling. Under reduced
   motion or data saving, the harness first checks that each painting
   stays paused, then uses its Play button.
2. When prompted, switch to another app for at least three seconds and
   return. Do this once per painting. The test pauses manually,
   measures resumption, scrolls each painting away and checks that
   writes stop. The second pass uses the same mounted readers.
3. Save the JSON on the device. It contains browser identification,
   local URLs and timings. Keep it local. Copy it to the workstation and
   run `node sdk/tiles/evidence.mjs report.json`. Stop the server after
   the run. Remove the Android tunnel with
   `adb reverse --remove tcp:8769`. Start a new server for each repeat.

## Automate the same route

On Linux with a local X display or Xvfb, Node 24 and CHROME set, run

```sh
node sdk/tiles/check-device.mjs ../kotona.app/public /tmp/reading.json
node sdk/tiles/check-device.mjs ../kotona.app/public /tmp/reduced.json --reduce
```

The check uses a fresh headed Chromium profile and a 390 × 844 CSS
viewport. It activates a second tab and checks document visibility.
It also tests the evidence checker with a spurious request and a hidden
write, and verifies that the server refuses a late decoder request.

## What the recording means

* A new path and no-store responses make the first visit a cold asset
  load for this fixture. The second painting can reuse browser state.
  The page records navigation, initial readiness and intersection times.
  First write starts at intersection, or explicit Play for a preference
  hold. First motion is the second observed sample. Canvas sample
  mutations follow the reader's writes. They do not measure scanout.
* The 30 Hz reader requests even samples on a 60 Hz timeline. Skipped
  counts refer to missing even positions between writes on a pass.
  The trace keeps manual pauses and visibility changes separate.
  A background tab demonstrates visibility suspension. OS process
  freezing, eviction and screen lock need separate device runs.
* The local server records asset names, content digests and response
  body bytes, including worker downloads absent from the document's
  Resource Timing entries. The first receipt request seals the route.
  Subsequent asset requests receive HTTP 503 and fail the run. The two
  receipt requests are excluded from totals. The return still has a
  network for control messages. Counts include the harness and posters
  but exclude headers, packet overhead and unrelated Kotona page assets.
* To compare energy, use the same hardware, brightness, refresh policy,
  screen area, thermal starting point and matched hardware-decoded video.
  Align an external power trace to the hold-start and hold-end wall
  timestamps, record a still baseline and repeat in alternating order.
  USB power can affect battery readings. Keep device energy, reported
  browser work and physically displayed frames as separate observations.

## Local check

One headed desktop Chromium run on Xvfb at a 390 × 844 CSS viewport
transferred 5,275,443 body bytes in 37 requests over loopback. The first
canvas writes came after 134 ms for rain and 147 ms for fire. On a
second scroll they came after 50 and 52 ms, with zero asset requests.
Both readers stopped writing offscreen and in a background tab. The
first writes after a 3.2 s tab switch took 47 ms each. A separate
reduced-motion run also passed with zero return requests. These short
checks exercise browser lifecycle behaviour. Physical phone power,
OS process suspension and display presentation still need device tests.

## Two phones

On 1 January 2027 both phones completed the 1.2 second route over USB.
Each pair gives rain, then fire. Both transferred 5.27 MB in 36 requests
and requested no assets on the return. Neither wrote while hidden.

| | Galaxy S25 Ultra, Samsung Internet 31 | Xperia XZ, Chrome 113 |
| --- | ---: | ---: |
| First write, cold | 273 / 234 ms | 988 / 965 ms |
| First write, return | 51 / 57 ms | 63 / 88 ms |
| Writes per second, cold | 29.9 / 29.7 | 29.8 / 27.9 |
| Writes per second, return | 30.0 / 30.0 | 30.0 / 29.4 |
| Skipped positions, all visits | 0 | 5 |
| Longest gap | 54 ms | 67 ms |
| First write after switching apps | 42 / 59 ms | 56 / 72 ms |

The Xperia first failed before drawing. Chrome 113 cannot iterate a
`ReadableStream` directly, so the worker stopped while loading. Its row
uses a reader corrected to call `getReader()`.
[A regression check](../../assurance/streams.test.mjs) removes stream
iteration and covers the SDK, light desk and web player loaders. These short runs
say nothing about heat, battery life or network delivery.

Opening the URL with `adb shell am start` can send a cross-site request,
which the server refuses with HTTP 403. Enter it in the address bar.
