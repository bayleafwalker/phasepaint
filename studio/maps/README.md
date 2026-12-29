# Editable maps for a living painting

[Depth and camera movement](DEPTH.md) · [Colour, light and HDR](COLOUR.md) · [Time and colour as independent dimensions](DIMENSIONS.md)

A flake can disappear behind a tree, reappear through a gap, or settle on a moving branch. Those are three different relationships to the same silhouette. Edit the silhouette and its attached snow in local coordinates. Let falling snow keep its own path through the scene.

The offline tool turns a PNG into editable grayscale maps. It compiles those maps directly into [LFB1](../../blood-native/life/README.md#program-contract) ink spans. Native Blood and Wasm read the same file. Neither player needs Python, a model, a depth buffer or the authoring files.

## Build and play

Run from the repository root with the [studio dependencies](../requirements.txt), Node 24 for the optional Wasm comparison and Nix for the Blood player. Keep your project in a new directory. All output directories below must be fresh. The input remains untouched.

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

## Review a change

```sh
python3 studio/maps/review.py studio/out/coast studio/out/winter studio/out/review --frames 97
node studio/maps/check.mjs studio/out/winter 97
python3 studio/maps/test_maps.py -v
```

The Python review checks that sources still produce the submitted pack with the same toolchain, then streams native frames. It checks opacity and locks throughout, saves five representative frames for visual review and writes `edges.png`. Gold marks changing pixels on depth, lock and swept foreground boundaries. Violet marks stationary boundaries and teal marks other changes. Inspect the joins in motion and the whole painting at fit. A global colour error may leave the boundaries intact. For edits to timing, inspect intermediate crossings and the loop seam as well.

The Node check compares every native pixel against the Wasm reader. The Python tests include a separate expected composition for moving snow, holes and revealed background. Set `PLAYER` to include that native test. The tests also exercise incorrect locks, malformed maps, clipping, stale source hashes, reproducible compilation and independent weather edits.

On the repository lighthouse with the settings above, native and Wasm agreed for 97 samples per weather choice, including the 96-sample wrap. Compressed sizes were 1,251,791 bytes clear, 1,312,430 cloudy, 2,158,085 rainy and 1,524,379 snowy. The moving foreground control separately covers 241 samples through the 48- and 60-sample clocks' joint wrap. Custom periods can have much longer joint loops. These checks cover the inputs described here. Artistic coherence still needs eye review.
