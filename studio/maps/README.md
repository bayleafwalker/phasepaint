# Editable maps for a living painting

[Depth and camera movement](DEPTH.md) · [Colour, light and HDR](COLOUR.md) · [Time and colour as independent dimensions](DIMENSIONS.md)

A flake can disappear behind a tree, reappear through a gap, or settle on a moving branch. Those are three different relationships to the same silhouette. Edit the silhouette and its attached snow in local coordinates. Let falling snow keep its own path through the scene.

The offline tool turns a PNG into editable grayscale maps. It compiles those maps directly into [LFB1](../../blood-native/life/README.md#program-contract) ink spans. Native Blood and Wasm read the same file. Neither player needs Python, a model, a depth buffer or the authoring files.

## Compare depth and carry weather into lighting

**Compare depth before applying** accepts a proposal from the current horizon or an 8-bit grayscale PNG of matching dimensions. Higher values move toward the viewer. Start with **Changed occlusions** to isolate differences crossing the cloud and precipitation thresholds (64, 96, 188, 248). Gold moves forward, blue moves back and violet indicates protected paint. The thresholds indicate possible changes in visibility. Individual masks still determine coverage.

Pick a connected colour or a box, then **Review**. The inspector shows the old and proposed values. **Every difference** also includes changes within a band. **Apply in scope** records the changes as one undoable correction, preserving existing depth edits and locked pixels. Compare further selections before discarding the proposal. Accepted pixels survive save and reopen. Proposals stay in memory until discarded or replaced. Review normals, shadows and ledges independently after a depth edit.

Choose the weather and use **Send to Light desk**, which opens the published desk in a new tab and passes it the painting directly. Nothing is uploaded. **Send to Remix** does the same with the finished painting. To keep a file, use **Export for Light desk**. Open the resulting `.maplight` in [Light desk](../light/). This transfers the chosen geometry, named inks, clock labels and lighting suggestions. Keep the project ZIP for future edits. Shared colours under a lock get a separate pinned layer. This can require additional ink slots within the 64-layer limit. Reduce the source palette on import if needed. Ordinary pack exports retain their existing layout.

## Edit locally in Map room

Install the [studio dependencies](../requirements.txt). Run one of these commands from the repository root and visit the printed loopback address in a current Chromium browser. Keep the process running while editing. All files and compilation stay local.

```sh
python3 studio/maps/editor.py demo.png --horizon 360
python3 studio/maps/editor.py studio/out/coast
python3 studio/maps/editor.py painting.zip
python3 studio/maps/editor.py frames/*.png --colors 40
```

A new painting uses a 48-colour budget unless you pass `--colors`. Compare Original with Base to see the loss. Start with `--front branch.png` to include a moving cutout. The browser also opens single PNGs and project ZIPs. A plain compiler directory has no correction history, so Map room treats its maps as entirely corrected and uses its base as the reference for future proposals. A directory extracted from a Map room ZIP retains its full editor state.

1. Choose **Depth edges** and inspect the arch. Gold marks jumps above 32 depth levels and lock edges. Mint marks other large changes in the active mask. Violet points out strong colour changes without matching jumps in uncorrected depth. This heuristic can flag texture and miss low-contrast contours. Check the enlarged detail and the full composition.
2. Use **Select colour** inside the opening to grow a four-connected region within the per-channel tolerance of the original pixel. Or drag a box. Choose depth, set the value to zero and **Fill selection**. Paint the stone at 200 after clearing the selection. Radius zero edits a single pixel. Keep a selection to constrain painting, mask import and regeneration across maps.
3. Switch to rain and paint zero under the arch. Switch to settle and **Regenerate** to pick up new depth ledges. Regeneration affects only the active map, skips corrected pixels and reads the current horizon. Normal and shadow proposals also use edited depth. View **Corrections** to see protected edits, including strokes equal to the proposal. **Release edits** clears protection under the brush without changing values. **Import mask** applies an aligned grayscale PNG as corrections, preserving prior corrections. Use it for external segmentation or depth estimates. Lock values snap to 0 or 255 at 128. Cap edits are restricted to the cutout.
4. Choose weather, seed, ink colours and clock periods. **Build preview** compiles the current maps and opens the actual pack in the Wasm player. Play or scrub across a crossing and its wrap. The number field reaches beyond the first 240 samples. Compare the packed size and layer count after edits. Changes invalidate the preview. Undo and redo retain up to 16 steps in this tab.
5. **Save project** downloads a ZIP containing compiler-ready PNGs, `maps.json`, the source reference, binary `edits-*.png` masks and `editor.json` with the recipe and weather. Keep this ZIP to revise the work. **Export pack** downloads `demo.qfp.gz` for playback. Extract the project and run the CLI build below with the same weather for a report and native review. A failed open leaves the current painting in place.

Keyboard users can tab to the canvas, move with arrows (Shift moves ten pixels), press Space to apply the tool or mark each box corner and Escape to clear selection. Ctrl/Command Z undoes, with Shift to redo. Pixel coordinates, ownership, active value, correction status and weather eligibility appear beside the enlarged view.

### Sequence motion and local light

Supply equally sized opaque PNGs in playback order, using zero-padded names. Map room finds the shortest exact repeating block using RGB hashes and displays its length and mean absolute luminance change across the seam. A partial or noisy repeat counts as one turn. It fits the first temporal Fourier component of luminance to each pixel. Magnitude below four levels is ignored. Stronger magnitudes suggest glint coverage and the angle suggests local phase. Inspect motion and phase separately. Select regions to suppress motion, shift their phase or restore the fit while keeping corrections. The default motion period assumes 12 fps with a minimum of 12 samples.

This is a stylised highlight over the first frame. It can mistake changing illumination for motion and cannot reproduce displacement, occlusion, audio or arbitrary video. The project keeps frame hashes and the fitted maps. Retain the input frames separately to refit a different sequence. See [regional footage tools](../../experiments/signals/) for richer representations.

New Map room projects use manifest version 2. Three extra grayscale maps drive a cloud shadow ink before surface highlights in cloud, rain and snow. **Shadow** sets coverage. **Light** controls local response, so a lit window can stay clear of shadows. **Normal** is one horizontal component estimated from depth differences, with 128 frontal. The response is `min(255, light × normal / 128)`, multiplied by shadow coverage before seeded thresholding. The shadow shares the cloud field and wind. Version 1 projects retain their original layers and output.

### Reproduce the editor checks

```sh
python3 studio/maps/test_editor.py -v
python3 studio/maps/test_receiver.py -v
PY=python3 node studio/maps/check_editor.cjs
```

The browser check uses the repository Playwright dependency and Chromium (set `CHROME` for a local executable). It exercises keyboard and pointer edits, selective regeneration, undo, invalid ZIP recovery, reopen, export, a narrow viewport and byte-for-byte CLI rebuild. Set `PLAYER` to include 49 native/Wasm samples. It prints a temporary directory with captures and both builds. A deliberately broken ZIP produces an expected HTTP 400.

## Build and play

Run from the repository root with the [studio dependencies](../requirements.txt), Node 24 for the optional Wasm comparison and Nix for the native Phasepaint Player. Keep your project in a new directory. All output directories below must be fresh. The input remains untouched.

```sh
mkdir -p studio/out
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
python3 studio/maps/paint.py init demo.png studio/out/coast --horizon 360 --colors 56
python3 studio/maps/paint.py build studio/out/coast studio/out/winter --weather snow
PP_PACK_DIR="$PWD/studio/out/winter" "$PLAYER"
```

Choose `clear`, `cloud`, `rain` or `snow` at build time. To keep a second version, supply a new destination. The report lists map hashes, the recipe, active ink layers, their uncompressed sizes and the delivered pack size. Keep the source art and map directory for future edits.

Start with an opaque sRGB PNG, at most 1720 × 720. Convert a colour-managed original to sRGB before import. The tool reads bytes directly. Up to 56 distinct base colours are preserved exactly by default. A larger palette requires an explicit `--colors` budget. That step is lossy. Compare `base.png` with the original, especially fine highlights. The lock map protects the resulting base.

## What to paint

Use 8-bit grayscale PNGs at the base resolution. Keep map values numeric and disable colour correction when editing them. Rebuilding reads your files as saved. Initialisation never runs as part of a build.

| File | Meaning | Editing example |
| --- | --- | --- |
| `depth.png` | Larger values are nearer. Clouds touch pixels below 64. Far, middle and near precipitation can cover surfaces below 96, 188 and 248 respectively. | Set a cliff to 200 and a hole through it to 0. Only the nearest precipitation crosses the rock. |
| `cloud.png` | Where a moving sky tint may appear. | Leave a window clear around a lit signal. Adjust cloud colour in the manifest. |
| `rain.png`, `snow.png` | Separate precipitation coverage fields. | Paint under an eave black to shelter the region from all bands of that weather. |
| `settle.png` | Snow that belongs to the static plate. | Paint upper ledges white and remove snow from water. |
| `motion.png`, `phase.png` | Strength of a two-ink travelling highlight and its local starting position. | Trace a current with the strength map. Ramp the phase along its path. Reverse the ramp to change direction. |
| `wind.png` | Horizontal drift. 128 is neutral. Higher values move flakes and rain right. Clouds sample the same field for lateral sway. | Paint a sheltered bay and a windier headland. |
| `lock.png` | 255 protects a base pixel from every effect. 0 permits edits. | Pin a fine railing. A moving foreground crossing a lock reports an error. |

For coverage maps, 0 disables the effect and 255 enables it. Intermediate values use a fixed seeded threshold at each pixel so coverage stays stable across frames. Phase values quantise to twelve held positions. The glint appears at each address for two positions per turn. Edit `maps.json` to change ink colours, seed and clock periods in 12 Hz samples. With the defaults, rain takes one second, shimmer two, snow four, sway five and clouds eight. Slower periods hold poses longer.

The automatic proposals use top-connected low-contrast sky, a horizon and a ground ramp for depth. Texture changes below the horizon suggest motion. Rising depth discontinuities suggest snow ledges. These are editable estimates. They can mistake water for a ledge or miss sky beneath an arch. Wind and precipitation start as uniform fields. An offline model can supply a replacement map with the same dimensions, orientation and meaning. Preserve the artist's edits separately when regenerating proposals.

## Moving foreground and crossings

Supply `--front branch.png` during initialisation to add one separate, aligned RGBA cutout with binary alpha. Paint the background behind that cutout on the base, including areas that motion will reveal. Leave at least one transparent column at each side for the default sway. The compiler extracts exposed upper pixels into `cap.png`. Edit that mask and the twelve signed horizontal offsets in `maps.json` to change the attachment and motion. The cap must stay within the local silhouette, including after an edit to `front.png`.

The compositor draws the base, cloud inks, highlights, settled snow, far and middle precipitation, the moving cutout, its cap and finally near precipitation. Both cutout and cap use the same pose. A gap exposes the current underlying weather. The base depth field describes only the underlying painting. It also clips the nearest precipitation, so reserve values of 248 and above for locations where that band must always be absent.

The current path supports a rigid horizontal translation of the cutout. Jointed movement, camera parallax, dynamic palette bindings and explicit geometry are covered in the linked design notes. The authoring tool uses the existing 64-layer, 32 MiB decoded and 64 million painted-pixel limits. Each visible cutout colour uses a layer. Reduce the palette if the report indicates an exceeded budget.

### A branch over water

Open a project with a foreground and set **Waterline** to the first reflected row, counted from zero. A line at 16 reflects row 15 onto 16 and row 8 onto 23. Select **pool** and paint the bank black. Use intermediate values to break the reflection into patches. The mask stays fixed as the branch moves. Locks always win. **Regenerate** fills uncorrected pool pixels with white and preserves corrections. Save the ZIP to keep those corrections and the waterline.

With the waterline enabled, **rain** splits each moving ink into dry and wet portions at the current position. **Snow** averages exposure along all twelve poses before applying **cap** in cutout coordinates. A sheltered twig stays bare and a deposit moves with the wood. Set **pool** to black everywhere to keep these responses without a reflection. Setting Waterline to 0 restores the previous cutout behaviour, including its original unsheltered cap.

The compiler reflects the visible side of the waterline after sampling shelter. It draws that image behind the actual branch. The reflection starts with 55% of the surface ink plus 15% of the motion ink. Wet wood starts with 69% of the dry ink plus 16% of the rain ink. **Export for Light desk** keeps each reflection linked to its source. Ordinary Blood playback uses the same sway clock and span reader as the branch. Projection clips at the frame. Perspective and refraction are outside this model. Rain can cost up to four layers per cutout colour including the two reflected parts. Empty parts are omitted.

The optional manifest pair is an integer `mirror` in 0 through height minus one and an aligned grayscale `pool.png`. Both require a foreground. Older foreground projects gain the controls on opening in Map room. Existing unbound packs keep their bytes. With `PLAYER` set, the receiver test compares complete native rasters across twelve poses in each weather, including a protected pixel, a masked bank and snow carried through partial shelter.

### Tilt a shoreline

Run from the repository root with the workshop dependencies available.

```sh
out=$(mktemp -d)/inlet
node studio/maps/inlet.mjs "$out"
node studio/maps/check.mjs "$out" 144
python3 studio/maps/editor.py "$out/inlet.zip"
```

This variation of Glasswater separates the gate, sky and bird from
the original drawing. **Build preview** shows the moving bird under
partial rain. Compare snow, then choose **shore**. Set **Left offset**
to −2 and **Right offset** to 3, then use **Tilt water in scope**.
Select a box first to confine the slope. The command overwrites shore
corrections inside the selection except at locked pixels. Undo restores
them. Paint individual values for a curved bank or a local distortion.

The optional `shore: true` field adds an aligned grayscale `shore.png`.
The local first water row is Waterline plus the byte minus 128.
For each destination row y at or below that line L, sample the same
column at row 2L − 1 − y. Missing sources stay transparent. The pool
and protection maps still gate each destination. Offsets can duplicate
or skip a source row, so inspect sharp edges when a slope changes.
A flat 128 plane reproduces the earlier pack byte for byte. The
compiler bakes the mapping into the existing Blood poses.

## Review a change

```sh
python3 studio/maps/review.py studio/out/coast studio/out/winter studio/out/review --frames 97
node studio/maps/check.mjs studio/out/winter 97
python3 studio/maps/test_maps.py -v
```

The Python review checks that sources still produce the submitted pack with the same toolchain, then streams native frames. It checks opacity and locks throughout, saves five representative frames for visual review and writes `edges.png`. Gold marks changing pixels on depth, lock and swept foreground boundaries. Violet marks stationary boundaries and teal marks other changes. Inspect the joins in motion and the whole painting at fit. A global colour error may leave the boundaries intact. For edits to timing, inspect intermediate crossings and the loop seam as well.

The Node check compares every native pixel against the Wasm reader. The Python tests include a separate expected composition for moving snow, holes and revealed background. Set `PLAYER` to include that native test. The tests also exercise incorrect locks, malformed maps, clipping, stale source hashes, reproducible compilation and independent weather edits.

On the repository lighthouse with the settings above, native and Wasm agreed for 97 samples per weather choice, including the 96-sample wrap. Compressed sizes were 1,251,791 bytes clear, 1,312,430 cloudy, 2,158,085 rainy and 1,524,379 snowy. The moving foreground control separately covers 241 samples through the 48- and 60-sample clocks' joint wrap. Custom periods can have much longer joint loops. These checks cover the inputs described here. Artistic coherence still needs eye review.

## Carry a surface across an edge

Focus the canvas, move to a good pixel with the arrow keys and press
**S**. Alternatively use **Sample at cursor** under **Sample a surface**.
Select which maps to carry. Drag or press Space at the destination to
apply **Paint surface**. Try depth, rain and snow to extend shelter,
or pool, motion and phase to redraw the edge of water. Release earlier
edits on the relevant map if you want to replace them.

A stroke works inside the selection and skips locked pixels. Each map
keeps its existing corrections independently. Undo restores every affected
map together. The ZIP saves the corrections. The temporary sample clears
when opening a project. Painting a surface leaves artwork, cutout
geometry and lock values alone.

For a moving branch, choose **cap**, build a snow preview and sample
a snowy pixel with **S**. Only the attached snow starts checked. Add
**rain** to carry the shelter value at the same time. Seek to another
pose and stamp on the branch. The cap follows the branch and its
reflection through the sway cycle. The rain correction stays where
the pointer landed. The selection applies in picture coordinates.
A lock at either the landing point or the corresponding local pixel
protects attached snow. Sampling outside the branch clears the cap
sample. Use the ordinary brush for edits on the original silhouette.

## Follow a curved bank with a gradient

Select a map and choose **Path gradient**. For a glint that travels down
a bend in a river, use **phase** and check **Set glint coverage to 255**.
Choose **From** 0, **To** 0 and **Extra turns** 1. Set a small radius and
click points along the water. Start at the upstream end. Try a negative
turn to reverse the flow, or add turns for more closely spaced glints.

**Round bends** softens the corners and retains both ends. Turn it off
for a hard turn around a pier. **Sample ends** reads both existing map
values from the first and last points. This is useful for blending a
depth edge or a waterline into the rest of the painting. For **shore**,
128 follows the project waterline, 126 raises the reflected surface two
rows and 130 lowers it two. For **cap**, work on the local cutout. Its
transparent pixels stay clear.

Inspect the proposal in **Mask overlay** or **Mask alone**. The pixel
readout shows the proposed change. Use **Apply gradient** to make it a
correction and **Build preview** to inspect actual playback. Undo and
redo cover the entire stroke, including glint coverage. To change the
path after applying it, undo, then choose the tool again. The points
remain available in this session until cleared or another project opens.
Save the project ZIP to preserve the applied map values and correction
marks. The ZIP does not store the control points.

For keyboard drawing, focus the painting, move with arrows and press
Space at each point. Shift moves ten pixels. Backspace removes the last
point, Escape clears the path and Enter applies the proposal. Set a box
or connected selection before drawing to constrain the result.

The [gradient tool](gradient.mjs) accepts 2–64 points. It optionally
cuts corners three times with the Chaikin algorithm, then measures
distance along the resulting polyline. Each pixel centre within radius
plus half a pixel uses the nearest point on that line. At a tie the
earlier segment wins. Self-crossings and tight hairpins can create
abrupt changes in phase. Use separate selected strokes where two
currents should pass each other. The tool does not infer a shoreline
or model water flow.

A lock vetoes all gradient writes. Existing corrections are held
independently per channel. A marked phase can therefore keep its value
while gaining glint coverage. **Release edits** on the affected map to
replace protected paint. A selection or lock clips the gradient without
restarting it. Phase wraps after 256 map values, then the compiler
quantises to the existing twelve glint poses. No new playback feature
or pack version is needed.

Run from the repository root with the usual Map room dependencies.

```sh
node --test studio/maps/gradient.test.mjs
PY=python3 CHROME="$(command -v chromium)" PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint" node studio/maps/check_editor.cjs
```

The geometry test checks 40 generated paths against an exhaustive
nearest-segment scan. The browser check draws a 26-pixel right angle on
the 64 × 32 pond, protecting a lock, a selection boundary and separate
phase and motion corrections. It exercises one-step undo and redo,
reopens the ZIP, regenerates phase and compares the pack bytes. A
sampled surface drag across several pointer moves also retains every
selected channel. With the native player enabled, the check compares
121 pond frames with Wasm and independently checks the expected glint
timing around the bend. A rounded return path tests the reverse direction
and continuity across the wrap.
