# What changes in one second?

[Measured values, witnesses and file hashes](results.json) · [Clock model](../../living/) · [Native programs](../../living/lifeblood/programs/)

A **change certificate for a specific sampling profile** answers a narrow
question. Given these opaque pixels drawn at 144 samples per second, how
many can change together, brighten, darken or reverse direction?

| Painting | Native grid | Samples checked | Max changed pixels | First peak sample | Max brighter | Max darker | Max simultaneous reversals |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Reed Light | 64 × 32 | 189,732 | 29 | 136,188 | 18 | 17 | 0 |
| North Mole | 96 × 48 | 2,880 | 40 | 600 | 22 | 22 | 25 |
| Last Ferry | 160 × 80 | 17,280 | 1,466 | 4,320 | 740 | 726 | 1,070 |
| [Glasswater](../../living/?scene=glasswater) | 160 × 96 | 5,184 | 1,034 | 288 | 530 | 507 | 570 |

Each column has its own maximum. A separate rolling measure counts local
reversals over 144 consecutive transitions. It peaked at zero for Reed Light,
186 for North Mole (sample 1,380), 3,167 for Last Ferry (sample 15,960)
and 2,918 for Glasswater (sample 4,308).
Total luminance reversed up to nine times in one second in the first two
paintings and Glasswater and twelve times in Last Ferry. Different pixels can drive each turn.

The native Phasepaint Player, both WebAssembly paths (sample and supplied phases)
and JavaScript reference agreed byte for byte on all 215,076 authored frames.
Native Blood event masks and both WebAssembly paths matched reference event membership at every sample.
These checks cover one complete joint loop of each sampling profile, including
the last-to-first transition. They exclude player padding, overlays, arbitrary
scrubs and display interpolation. Native event queries have separate
[selected-vector tests](../../living/direction.test.mjs).

Choose **Inspect busiest transition** in the [scene editor](../../living/)
to find this transition in any version 2 painting with a clock, including
edited and huge ones. Scrub the changed pixels to see the departing and
arriving owners. Select an owner in the stack to inspect the layer.

The editor searches one loop at 144 Hz, up to a million samples. It adds up
what each layer changes, which no transition can exceed, then draws the
promising ones until no other can win. It says so when it runs out of time
or the loop is longer. A test requires the same sample and count as this
report for all four paintings.

## Method

The [phase enumerator](../../living/phase-proof.mjs) streams the Cartesian
product of pose and event boundaries. Each combination selects one constant
region of phase space. For every region the checker compares supplied-phase
native Blood and Wasm pixels and event membership against the source scene. This covers
12,220 cells in total, comprising 652 for Reed Light, 240 for North Mole,
6,144 for Last Ferry and 5,184 for Glasswater.
An event can change without altering a pixel.

The sampled check separately caches only the pose combinations visited at
144 Hz (652, 192, 1,680 and 432 respectively). It computes the exact sample
loop from the rational drivers and streams the matching native crop at
each sample. It rejects short output or mismatches. It uses two seconds of cyclic history
before sample zero to initialise the moving window and its direction state.

The source renderer groups consecutive layers on one clock, retaining
up to 16 MiB of rendered groups. Each group uses opaque paint and binary
coverage, so the topmost nontransparent pixel determines the result.
Every 211th independent cell, starting at zero, is also checked with the
ungrouped renderer. The reference falls back to ungrouped rendering
when another group would exceed the cache budget. Glasswater has as
many independent cells as scheduled samples by coincidence. Its
schedule visits only 432 pose tuples.

- Changed area counts unequal opaque RGBA pixels.
- Direction compares linearised sRGB luminance using weights 0.2126, 0.7152
  and 0.0722, rounded to one part per million. Same-luminance colour changes
  count toward area only.
- A local reversal occurs when a pixel changes luminance in the opposite
  direction to its last nonzero change within 144 samples, inclusive.
  Holds leave the last direction intact. The rolling total sums those
  events over 144 consecutive transitions. One pixel can contribute many
  times. Aggregate reversals apply the same rule to the sum of luminance
  over the entire image. No minimum contrast or area threshold is assumed.

## Independent comparison

FFmpeg 9.0.2 processed the **first 20 seconds** of each native crop after
conversion to RGB24. The filter used
`photosensitivity=frames=144:threshold=1:skip=1`. Its metadata reported no
frames with a factor below one in any excerpt. Both Reed Light and Last Ferry
reach peak area outside those excerpts. This comparison measures the filter's response, using
its own state, thresholds and sampling. It does not duplicate the counts.

Three generated 64 × 32 controls stay in memory and are never displayed.
The still had no changes or attenuation. With the whole field alternating
between black and white, the filter attenuated 131 of 144 frames. Inverting
four-pixel stripes produced 2,048 local reversals on every cyclic step and
zero aggregate reversals. The filter attenuated zero frames of that control.
Neither the total nor a quiet filter result rules out strong local changes.

This comparison cannot establish safety or compliance. It does not classify
moving or reversing stripe patterns, red transitions, viewing angle, screen
brightness, presentation cadence or physical display response. IRIS was
unavailable on this host. A separate pattern review and pause control remain
important.

## Reproduce

From this directory use Node 24, FFmpeg with photosensitivity metadata and a
Phasepaint Player supporting `--crop-stream`. Set `FFMPEG` for another executable.
The checker streams raw frames through pipes. It keeps only the reference
cells, rolling state and bounded comparison excerpt in memory.

```sh
export PLAYER="$(nix build ../../..#blood --no-link --print-out-paths)/bin/phasepaint"
node --test --test-isolation=none change.test.mjs
node report.mjs > /tmp/phasepaint-change.json
diff -u results.json /tmp/phasepaint-change.json
```

The report includes the FFmpeg version and hashes of the compressed programs
and WebAssembly module. Re-run after changes to the samples, player, driver
profile or filter version.
