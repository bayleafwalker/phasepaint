# Physical camera updates on a retained texture

A 960 × 540 camera moved a pixel diagonally per sample over the demo
painting. The host received whole rectangles in physical buffer order
from [Blood](../../blood-native/viewport/). A shader resolved both seams.
For the comparison the same updates were expanded to full ring contents
before timing. Each measurement used 23 updates after initialization.
The table reports median microseconds per update over eight alternating
pairs on an RTX 3090 through Chromium ANGLE OpenGL ES 3.2.

| Scene | Rectangle bytes | Full bytes | Submit rectangles / full | Through readback rectangles / full |
| --- | ---: | ---: | ---: | ---: |
| Held at sample 71 | 139,716 | 47,693,536 | 137 / 332.5 | 159 / 352 |
| Advancing samples | 22,381,532 | 47,693,536 | 239 / 332.5 | 326 / 352 |

The moving case was close. Before merging adjacent rectangles, 485 calls
over the moving batch gave 389 µs through readback against 363 µs full.
Exact joins reduced the batch to 282 calls. In the [recorded run](upload.jsonl)
two of eight moving batches still took longer than a full transfer. Retain
a dense path and measure on the actual device. The two versions were
measured in separate runs, so timing differences include machine load.

Submit includes packet checks, WebGL calls, drawing and error checks.
A single synchronous one-pixel readback after the batch accounts for
queued work. Each final frame was separately read in full and compared.
These figures exclude native drawing, packing, process transport,
presentation, scanout and screen response. They do not measure GPU time
alone or imply a refresh rate.

A separate 127 × 69 adversarial path compared every byte of 64 crops,
including holds, both seams, distant seeks and jumps, with the linear
Blood reference. It took 627,112 bytes against 2,243,328 full RGBA bytes.
Forcing a single rectangle took 2,001,652 bytes. The RTX and SwiftShader
checks each exercise five malformed packets per mode.

```sh
out=$(mktemp -d)
nix develop .#blood -c bash blood-native/viewport/build.sh "$out/viewport"
export CHROME="$(command -v chromium)"
node assurance/viewport/texture-check.mjs "$out/viewport"
node assurance/viewport/texture-check.mjs "$out/viewport" --hardware
node assurance/viewport/upload.mjs "$out/viewport"
```

Use a Wayland session for hardware checks. Run the separate
[CPU checks](README.md) with the same binary.

## When is copying extra paint worthwhile?

The optional Blood modes `join` and `wide` allow 512 or 4,096 extra
pixels per saved call respectively. Each incoming rectangle tries the
cheapest earlier candidate whose bounding box is clear of every other
rectangle. After a successful join the last pending rectangle takes its
place. The pass runs only for lists of two to 64 rectangles. It uses
the already complete ring, leaving the staging copy count unchanged.

These [twelve interleaved triplets](joins.jsonl) used the same 23-update
path on the same GPU. Each mode ran first four times. Median times are
microseconds per update including a final single-pixel readback. The
table excludes initialization and the native cost of preparing packets.

| Camera | Mode | Calls | Stream bytes | Submit | Through readback |
| --- | --- | ---: | ---: | ---: | ---: |
| Held | delta | 90 | 139,716 | 159 | 180.5 |
| Held | join | 68 | 139,364 | 148 | 170 |
| Held | wide | 64 | 177,660 | 141 | 161 |
| Moving | delta | 282 | 22,381,532 | 241 | 261 |
| Moving | join | 245 | 22,389,672 | 250 | 270 |
| Moving | wide | 154 | 22,890,776 | 245.5 | 265 |

The exact path remains the default. The wide setting traded about
half a megabyte for 128 fewer calls during motion, without improving
the median here. Test the actual host, including packet preparation
and display, before choosing a price. The harness checks final crops
after timing. Independent comparisons checked 261 physical frames per
mode and 128 readbacks per backend across the two additional modes.

Build the [viewport runner](../../blood-native/viewport/) as `$viewport`.
With Chromium on Wayland and CHROME set, run from the project root.

```sh
python3 -B assurance/viewport/joins.py "$viewport"
node assurance/viewport/texture-check.mjs "$viewport" --joins
node assurance/viewport/texture-check.mjs "$viewport" --joins --hardware
node assurance/viewport/upload.mjs "$viewport" --joins
```
