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
