# How much does a fixed loop cost?

A visitor to [The Last Collection](https://kotona.app/phasepaint/#post)
can stop at 57 letters, move ahead by a tenth of a second and see 49.
What if a publisher knows in advance which state they want? A single
animated picture is a useful alternative. A fair comparison gives it
only the pixels it needs and lets it stop storing identical frames.

## How to repeat the measurement

Use Node 24, the project dependencies, FFmpeg with libx264 and
libx264rgb, and ffprobe. Run from the repository root.

```sh
out="$(mktemp -d)"
node present/stage/build.mjs "$out/site"
node --test present/stage/video.test.mjs
node present/stage/video.mjs "$out/site" > "$out/movies.json"
```

[The sampler](video.mjs) verifies the edition, opens its Blood Wasm and
programs and runs the same clock code as the slides. It inspects the
interior of all 144 time steps in each second, including those the host
can sleep through. Only opaque, native-size RGB images enter the encoders.
The 160 × 80 ferry completes a joint cycle of wind, current and passage
in 120 seconds. With the boat fixed at sample 288, the other clocks
return to their starting positions after 15 seconds. The 256 × 128 rack
uses samples 100 and 101 in separate four-second loops. The 160 × 80
sorter plays out both histories over eight seconds and comes to rest.

* **H.264** samples every sixth tick. Both MP4 files use one thread,
  24 frames per second and the medium preset. The ordinary encode
  uses CRF 18 and 4:2:0 chroma. The RGB one uses CRF 0. Probe the
  streams, decode both and compare all colour channels against the
  samples. A single error in the lossless version fails the run.
* **Animated WebP** uses lossless compression, effort 6 and the
  minimum-size option. One pass takes the same 24 frames per second.
  Check every sample at its midpoint and check total duration and frame
  boundaries to one millisecond. The second pass keeps each distinct
  image until its next change. Round absolute boundaries to the nearest
  millisecond and take differences. Verify all decoded pixels and every
  delay. Real browsers can schedule short frames differently.
* **Timing** compares each source tick with the most recent 24 Hz
  sample before encoding. A disagreement counts once for each tick
  it lasts. The count says how long those signals differ. It cannot
  say which frames an actual display showed. A pose that appears
  slightly late can contribute to the count even if it is never lost.

The comparison excludes audio, a poster, the HTML and controls around
each option, browser and decoder installation, scaling and network
headers. A fixed animation needs no Phasepaint runtime. A new host for
Phasepaint needs the Wasm plus the code that drives it. For the complete
cost of opening and navigating the talk see the [browser measurements](FINDINGS.md).
These examples exercise small pixel paintings. They say little about
photographic media, encoder power or decoding cost.
