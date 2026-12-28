# Reed Light and North Mole

[Open the scene lab](https://bayleafwalker.github.io/phasepaint/experiments/living/) · [Download both paintings](collection.living) · [Roadmap](../../ROADMAP.md)

Choose **north-mole** and play the 240-tick loop. Watch the moving light pass behind two fixed bars. Seven broken reflections cross the water on a separate clock. At tick 24 the passing-light marker appears. Reed Light is the original three-layer control with a 15,811-tick loop.

Select **beam** and pin a frame. Step forward, change the ink or edit the path, then save a comparison. The PNG contains two clean composites cropped to the union of the layer’s poses. Its name records the painting, layer, origin and both ticks. Bounds shows the authored rectangle. Solo and onion skin apply to preview only. A bookmark saves one tick and layer per scene id on this browser. Recall pauses at that view. Forget removes it. Seeking alone never writes a bookmark. When storage is blocked, bookmarks last for the tab.

Undo histories stay separate while switching paintings. Opening a file replaces the collection. Save edits before opening another file. A single file or collection fits in 1 MiB. A collection holds up to eight scenes with distinct ids. Each entry has a SHA-256 integrity check. Reordering entries is allowed. Digests do not establish authorship. Imported loops longer than one million ticks use a one-million-tick inspection window.

## Build and compare offline

With the repository dependencies installed, use Node 24 and the Blood player. Run in this directory. The last command requires Chromium and Playwright. The browser test serves the checkout through local request interception.

```sh
export PLAYER="$(nix build ../..#blood --no-link --print-out-paths)/bin/phasepaint"
node --test --test-isolation=none *.test.mjs ../../engine/living-bridge.test.mjs
CHROME=$(command -v chromium) node check.cjs
out=$(mktemp -d)
node publish-example.mjs "$out/build"
node ../../engine/living-bridge.mjs "$out/build/collection.living" --scene north-mole --out "$out/demo.qfp.gz"
cmp "$out/build/north-mole.qfp.gz" "$out/demo.qfp.gz"
PP_PACK_DIR="$out" "$PLAYER" --seek demo 24 > "$out/frame.rgba"
```

The example builder writes editable JSON, generated coverage, review reports, two QFPs and the collection to a fresh directory. It makes no network calls. The native player uses the compiled QFP. Collection selection happens in the offline compiler. Use a fresh output path for each export.

## What the checks cover

- **Assets.** Run `node assets.mjs plate.png report.json scene.json edited.json` to replace the first full plate from an opaque PNG. Omit the last two arguments for inspection alone. Materials follow first appearance. The report includes dimensions, coverage, high-bit-first binary masks and hashes. The importer merges matching horizontal runs into rectangles and rejects more than 256 colours or 64 total layers. Arbitrary photographic plates will usually exceed those bounds.
- **Generation.** [Bake and verify](GENERATION.md) one cropped mask per phase. The live renderer evaluates the recipe directly. The shipped collection stores the recipe. A test compares every pixel across all 163 local phases of the original ripple.
- **Review.** The report samples pose boundaries and up to sixteen ripple phases plus the initial view. It measures bounds, area, direction, phase, wrap and tick-zero occlusion. Constant area is a limited rigidity check. Exact landmarks and an independent scalar compositor catch additional faults. Review still requires looking at the result.
- **Native.** The compiler accepts up to 256 × 128 scene pixels on a 1720 × 720 sky-coloured plate. It flattens static layers and evaluates overlapping motion in draw order. Intersecting swept rectangles share a period up to 384 ticks. Disjoint groups keep independent clocks. Compiles are bounded by 64 million layer pixels, 64 output tracks and the 32 MiB decoded pack limit. Browser and Blood are compared on eight North Mole seeks. Native tests cover thirteen Reed Light seeks and 25 overlapping-layer seeks.

This is a portable scene experiment. General mask layers, pinned articulated joints, native runtime collection switching and persistent event delivery remain open. The Orchard uses a separate shader pipeline.
