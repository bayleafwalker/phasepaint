# Windows that wake

[Open the explorer](index.html) on a static host serving the repository root.
For a single offline file, run `node build.mjs` here and open
`dist/index.html`. The build inlines the CSS, modules and the checked-in
[Night Mail shader](../../giga/plate.frag). Playback needs WebGL2 and no
connection. The public standalone build is 41,089 bytes before HTTP
compression and 14,926 bytes with Node 24 gzip. The size varies with the
source plate. The build prints both counts.

## Try it

- Start playback. The town windows move inside an outlined rectangle.
  The rest of the plate stays at tick zero.
- Select **Park**. The rectangle falls outside the camera and the player
  stops requesting animation frames. Select **Cross edge**. The player
  seeks directly to the new phase, draws the new camera once and updates
  just the moving intersection from then on.
- Click a cell. Zoom or drag, then choose **Centre on pin**. The pin keeps
  its world coordinates. Arrow keys pan, Shift plus an arrow moves one
  world cell, and plus and minus change zoom.
- Enter `5760000000137` as a tick and seek. This is the same phase as
  tick 137 after one billion 24-second cycles.
- Choose **Drifting Static**. The moving rectangle occupies a small patch
  near the far corner of a 3,440,000 × 1,440,000 field. Compare **Overview**
  and **In motion**. An overview can have cells between sampled positions.

## What was measured

On Chromium 159.0.8154.112 with ANGLE SwiftShader and again with ANGLE
on an AMD Radeon RX 9070 XT, the scheduled and
unconditional WebGL2 draws matched byte for byte in **230 complete RGBA
readbacks**. This covered 13,401,576 compared bytes, including direct seeks,
repeated phases, tiny cameras, high coordinates and resizing. Another 21
single-cell draws matched individual samples from a 3,440 × 3 overview of
the 4.95 terapixel field. An independent integer calculation selected those
cells. The [handout comparison](../native-host/README.md#same-model-gpu-check)
also checks the shader against native GLES, the exported PNG and the image
embedded in the PDF.

Each row below follows one warm-up draw at 192 × 80. The control redraws
the entire viewport at each of 24 successive phases, 211 ticks apart. Its
total for each row is 24 draws and 368,640 submitted pixels. The experiment
counts the actual scissor areas submitted to WebGL and reads back both
buffers after every update.

| World           | Camera           | Scheduled draws | Submitted pixels | Share of control |
| --------------- | ---------------- | --------------: | ---------------: | ---------------: |
| Night Mail      | Park             |               0 |                0 |               0% |
| Night Mail      | Edge             |              24 |           92,160 |              25% |
| Night Mail      | In motion        |              24 |          192,000 |            52.1% |
| Night Mail      | Cross and return |              13 |           72,960 |            19.8% |
| Drifting Static | Park             |               0 |                0 |               0% |
| Drifting Static | Edge             |              24 |           46,080 |            12.5% |
| Drifting Static | In motion        |              24 |           92,160 |              25% |
| Drifting Static | Cross and return |              13 |           51,840 |            14.1% |

The crossing run parks for six updates, moves to the edge for twelve, and
returns for six. Two whole-camera draws account for both transitions.
The two fixed moving views changed on all 24 updates in both worlds. A
frozen renderer would fail this check. The parked control stayed unchanged.

A separate disconnected test opens the 860 × 360 explorer, verifies that
the animation request and draw counters stay fixed while parked, then checks
that visible playback resumes. The planner also skips all 2,880 time-only
updates over one cycle in both parked views.

These are correctness and work-count measurements. A scissor can save
fragment work while other GPU, compositing or memory costs remain. The
readbacks force synchronisation. They cannot establish hardware speed,
mobile energy use, display refresh rate or exact GPU fragment counts.

## Spatial contract

[The scheduler](world.mjs) uses half-open integer rectangles. For output
column `i` and width `n`, the sampled world cell is

```text
origin + floor((2i + 1) × span / (2n))
```

Binary search finds the first sampled column or row on each side of the
moving rectangle. A geometric overlap with no covered samples needs no draw.
The GPU computes the same quotient by splitting the span into quotient and
remainder before multiplying. This avoids signed 32-bit overflow even when
the viewport spans 3,440,000 world cells. The arithmetic is checked up to
16,384 output samples per axis, subject to the actual GPU limits. A marker
projects its cell centre continuously into CSS coordinates. Pan, zoom and
resize always start from that retained cell.

The clock accepts nonnegative safe integer ticks at 240 Hz. Reduction modulo
5,760 happens before conversion to a shader float. Only visible motion
requests browser animation callbacks, with updates capped at 24 per second.
When playing, elapsed time continues across parked views and hidden tabs.
The next user or visibility event projects the current phase directly.
Camera, output size, scene or motion-bound changes require a full draw.

## Integration boundary

[The renderer](gpu.mjs) adapts the public procedural plate and the
[viewer palette](../../../web/night.js). Both time and ink lookups freeze
outside an authored rectangle. The original panorama animates other
regions too. A host cannot infer that those pixels are static. The noise
study retains the shader’s 32-sample function and supplies world coordinates
and a periodic displacement. Its camera can visit the whole virtual field.
Neither experiment allocates a world-sized framebuffer.

The [viewport adapter](gpu.mjs) keeps the moving and fixed palettes at
high precision and explicitly rounds each output to RGBA8 before writing
the framebuffer. Both WebGL2 and the native handout consume this adapter.
The comparison covers those viewports. A portable package renderer would
need explicit moving bounds for each material, a dependency rule for effects
that extend those bounds, conservative redraw on unknown effects, and the same
coordinate fixtures on both hosts. The current model handles one rectangle
per scene and keeps the browser drawing buffer for partial updates.

## Reproduce

From this directory use Node 24. The browser checks use the repository's
Playwright development dependency. Set `TEST_CHROME` to an existing Chromium
binary if the Playwright browser is unavailable.

```sh
node --test world.test.mjs
node build.mjs
node render-check.mjs
node browser.mjs
PP_MATCH_GPU='AMD Radeon RX 9070 XT' node render-check.mjs
```

The last command is optional and needs a Wayland session. Replace the
GPU model with the one you intend to check.

The renderer check fulfils all test resources in memory. The UI test opens
the offline file and writes two screenshots under the ignored `dist/`
directory. To include this explorer in another static build, import
`standalone` from `./build.mjs` and write its returned HTML string.
