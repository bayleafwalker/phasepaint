# Phasepaint Player in the browser

Open a `.phasepaint` file or any `.qfp.gz` painting. Palette packs (QFP) use the
runtime described below. Layered paintings play at their own shape through the
[Studio reader](../experiments/living/lifeblood/painting-file.mjs), on the CPU.
Paintings larger than 1720 × 720 can be explored: wheel or pinch to zoom, drag
to pan, and double-click to zoom in. With the keyboard use the arrows (Shift for
longer steps), plus, minus and 0 to fit. A paused view draws nothing. Any
[contract size](../assurance/large/CONTRACT.md) opens, and only the visible
rectangle is drawn. [Measurements](../experiments/living/lifeblood/LARGE.md). For a living painting
with independent layer clocks, try the [standalone viewer](https://kotona.app/phasepaint/painting/).
Both are ways to use Phasepaint Player. [Engine and format boundaries](../ARCHITECTURE.md).

[Open the player](https://bayleafwalker.github.io/phasepaint/web/?gpu). Open painting reads a local file in the browser. The CPU path runs the Phaseblood compositor written in Blood and compiled for Wasm. JavaScript handles transport, scheduling and presentation. WebGL2 uses Blood-generated indices and colours for dense draws. Unsupported layers such as ordered sprites fall back to the CPU. The panorama has a separate procedural shader. For layered LFB1 scenes use the [program reader](../experiments/living/lifeblood/#drive-a-compiled-painting). The [architecture guide](../ARCHITECTURE.md#compatibility) explains the formats.

The timing line starts with the active renderer. The switch button names the destination. The live counter averages main-thread time inside draw over roughly one second at 12 ticks per second. CPU includes Blood Wasm composition and Canvas2D submission. GPU includes palette updates and WebGL command submission. GPU execution can continue after the call returns. The benchmark below adds a synchronous readback on WebGL.

## The Passing Light at 1720 × 720

| Work per tick | Median ms | p95 ms |
| --- | ---: | ---: |
| Native Blood composition | 0.688 | 1.898 |
| Blood Wasm composition | 1.6 | 6.7 |
| Blood Wasm with Canvas2D | 1.9 | 5.4 |
| Blood with WebGL2 and one-pixel sync | 0.20 | 0.8 |

Medians of three runs of 384 ticks after 16 warmups on Ryzen 7 7800X3D, RTX 3090 and Chromium 159 under Wayland. Machine load varied. Native p95 ranged from 0.873 to 6.06 ms. Only the first two rows time equivalent composition work. Presentation calls have different synchronization costs. These timings exclude display scanout and do not establish sustainable refresh rate or energy use.

All 384 frame CRCs matched the native review on both browser paths. The test also checks wrap, six native seeks and a deliberately flipped pixel with --inject (expect failure). Hashes test agreement, not artistic quality.

## Reproduce from the repository root

Use Node 24, Playwright and hardware Chromium in a Wayland session. Set CHROME to the Chromium executable. Rebuild both checked-in modules with Blood 0.0.25 and wasm-ld on PATH via `bash web/build.sh` after changing the shared compositor or exports. The compact offline reader and this player use `runtime.wasm` (opt z). The SDK browser build serves `runtime-fast.wasm` (opt 3) as `pack.wasm`. Each host delivers one module. See the [indexed submission measurements](../sdk/#indexed-fullscreen-submission).

```sh
export PLAYER="$(nix build --no-link --print-out-paths)/bin/phasepaint"
python3 assurance/load.py Blood="$PLAYER"
out=$(mktemp -d)
nix run .#review -- --out "$out/demo"
export REPORT="$out/demo/report.json"
node web/compare.cjs
node web/compare.cjs --inject
```

For custom packs pass the gzip path, use a matching --pack review and unset PLAYER unless the native demo slot points to the same pack. Use --sprites to allow CPU fallback.
