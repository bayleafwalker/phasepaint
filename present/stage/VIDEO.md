# How much does a fixed loop cost?

A visitor to [The Last Collection](https://kotona.app/phasepaint/#post)
can stop at 57 letters, move ahead by a tenth of a second and see 49.
What if a publisher knows in advance which state they want? A single
animated picture is a useful alternative. A fair comparison gives it
only the pixels it needs and lets it stop storing identical frames.

## What changed the decision?

The [two-belt comparison](counter/#would-a-movie-be-smaller) also measures
a complete four-slide talk. The first fixed WebP took 26,052 bytes. A
local browser transferred 35,878 body bytes for the interactive website,
including its [reading view](counter/#what-if-the-player-script-never-arrives).
The three WebPs covering both belts together and each belt held took
56,600 bytes in total.

For a short fixed view the animated image won. Even two complete WebP
loops of the rack, one at each count, took 20,634 bytes together. The
single 25,477-byte scene let the audience choose from 111 observations
and move the light independently. The 120-second ferry made the reverse
case. Its 20,673-byte program plus 11,970 bytes of shared Wasm fit in
32,643 bytes before the host. A lossless animated WebP of that crossing
took 548,606 bytes.

| View | Seconds | Scene | H.264 4:2:0 | H.264 RGB | WebP at 24 Hz | WebP at each change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Sailing | 120 | 20,673 | 1,192,933 | 1,660,902 | 530,142 | 548,606 |
| Moored | 15 | 20,673 | 110,465 | 148,212 | 45,186 | 46,478 |
| 57 waiting | 4 | 25,477 | 28,709 | 38,664 | 9,692 | 10,324 |
| 49 waiting | 4 | 25,477 | 28,359 | 37,908 | 9,678 | 10,310 |
| Both histories | 8 | 14,517 | 19,572 | 30,376 | 7,092 | 7,092 |

All sizes are file bytes. Repeated scenes in this table share a single
file. The [results](proof/movies.json) include the encoder versions,
number of changed images, decoded errors and maximum timing offsets.
The ordinary H.264 files changed some channels by 103 to 180 levels.
RGB H.264 and both kinds of WebP reproduced all their input pixels.
A complete host also needs code and controls. The measurements in
[the publication trial](FINDINGS.md) include their cost.

## What happened to the timing?

Sampling every sixth tick gave the same sorter image on all 1,152 source
ticks. On the sailing ferry, the most recent 24 Hz image differed from
the current painting for 1,792 of 17,280 ticks. For each held rack the
count was 40 of 576. These differences arise before compression.

There was a second trap. The WebP writer turned 48 seven-millisecond
holds into 100 ms holds on the crossing. It produced 124,464 ms of
animation for 120,000 ms of input. The moored boat gained 558 ms.
An independent tiny case reproduced the substitution for delays up to
10 ms. The sampler records the duration it got, restores the requested
durations in the animation frame headers and decodes the result again.
This keeps the file length and compressed image data unchanged. The
repaired timestamps deviate by less than half a millisecond from the
source boundaries. A particular browser can still lengthen a short hold
at presentation time.

## How to repeat the measurement

Use Node 24, the project dependencies, FFmpeg with libx264 and
libx264rgb, and ffprobe. Run from the repository root.

```sh
out="$(mktemp -d)"
node present/stage/build.mjs "$out/site"
node --test present/stage/video.test.mjs
node present/stage/video.mjs "$out/site" > "$out/movies.json"
```

[The sampler](video.mjs) verifies the edition, opens its Phaseblood Wasm and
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
* **Animated WebP** uses lossless compression, quality 90, effort 6 and the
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
