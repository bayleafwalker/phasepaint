# Paint a short SVG preview

![Beam, ripples and semaphore at North Mole](north-mole.svg)
![A reed light and its reflection](reed-light.svg)

The two images here run on declarative SVG fill animations. Each path holds
all the horizontal runs with the same colour history. A held pose changes
only at its own boundaries. For instance, the beam and water in North Mole
keep their separate five-second and four-thirds-second clocks. The files
contain no scripts, embedded video or external downloads.

## Scope

The exporter accepts opaque disjoint palette tracks from QFP1, including
LF01 integer phase clocks, and QFP2 with raw, u16 and delta-offset blocks.
It rejects partial alpha, overlapping tracks, sprite commands, unknown
trailers and sampled periods above 4096. The optional arguments crop the
upper left of the native canvas and merge equal square cells only after
checking every source pixel. The small scenes use the original authored
dimensions. The Orchard has 2 × 2 equal pixel blocks and keeps its native
1720 × 720 display dimensions.

The SVG starts at its own local time and has no event delivery or external
phase controls. Fractional seconds round in the viewer. Keep the source pack
for editing and exact seeks. Embedded animation behaviour depends on the
viewer. The test only covers a local Chromium instance.

## Reproduce

From this directory with Node 24, project dependencies, Chromium and a
current native Phasepaint player, use a fresh destination.

```sh
out=$(mktemp -d)
node export.mjs ../../living/lifeblood/packs/north-mole.qfp.gz "$out/north-mole.svg" 96 48 1
node export.mjs ../../living/lifeblood/packs/reed-light.qfp.gz "$out/reed-light.svg" 64 32 1
node export.mjs ../../directions/orchard.qfp.gz "$out/orchard.svg" 1720 720 2
node --test export.test.mjs
PLAYER="$(nix build ../../..#blood --no-link --print-out-paths)/bin/phasepaint" CHROME=$(command -v chromium) node check.mjs
```

The check pauses an inline SVG at the midpoint of each selected sample and
compares every displayed pixel with a native Blood seek. It then displays
the same SVG in an image element and checks that two screenshots differ.
The optional `--no-cpu` runs only the exact comparisons.

## Local pilot

Headless Chromium 159.0.8154.107 matched all 22 selected frames, including
wraps. Both small exports are checked in. The full Orchard export is
generated on demand because its moving geometry is expensive to repaint.

| Scene | Animated paths | SVG bytes | gzip bytes | Still CPU % | Animated CPU % |
| --- | ---: | ---: | ---: | ---: | ---: |
| North Mole, 96 × 48 | 80 | 22,342 | 2,296 | 0.00 | 0.33 |
| Reed Light, 64 × 32 | 631 | 155,931 | 7,032 | 0.00 | 0.67 |
| Orchard, 1720 × 720 | 535 | 6,657,134 | 1,036,011 | 0.00 | 228.70 |

Each CPU column reports the median of three 3-second windows after 500 ms
warmup. The control removes the animation tags from the same geometry.
DevTools process CPU deltas across surviving browser processes are summed
and divided by wall time, so 100% means one logical core. Levels near
0.33% are near the counter resolution here. The animated Orchard ranged
from 214.83% to 237.36% in this run. These measurements depend on the host, headless
scheduling and viewport. They do not measure display cadence, power or
laptop battery drain. Use this route for small previews. Check motion
and CPU at the intended size before shipping larger ones.
