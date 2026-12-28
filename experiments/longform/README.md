# One painting, seven clocks

[Play the lighthouse study](https://bayleafwalker.github.io/phasepaint/web/?long&gpu). Pause and use **Skip 1 hour** a few times. The distant sky changes while short reflections keep their own rhythm. This variation on *The Passing Light* uses the original plate with a new score. It occupies 915,989 bytes whether playback lasts ten minutes or ten days. The clocks repeat, and their combined period can be much longer than any individual cycle. This does not imply a unique image on every tick.

From the Phasepaint root on x86-64 Linux, use the bundled score directly.

```sh
export PLAYER="$(nix build --no-link --print-out-paths)/bin/phasepaint"
export PP_PACK_DIR="$PWD/experiments/longform"
"$PLAYER" --check
"$PLAYER"
```

## From a still

With Python, NumPy, Pillow and SciPy installed, supply an opaque 1720 × 720 PNG. The compiler runs offline and writes a new file. No model or Python code runs during playback.

```sh
work=$(mktemp -d)
python3 experiments/longform/paint.py demo.png "$work/demo.qfp.gz" --cove
PP_PACK_DIR="$work" "$PLAYER"
```

Omit `--cove` for automatic lighting on another painting. A deterministic k-means fit groups colours on a sample and assigns every pixel. Distance to the region boundary softens the effect. Handwritten rules assign tint, pulse and period by brightness rank. Use `--ticks 96 156 372 913 43200 1036800` to change those periods, in ticks at 12 Hz. This method can group unrelated objects. It proposes illumination and cannot infer a plausible story or hidden geometry.

Supply `--mask silhouette.png` instead for paired edge motion plus automated light. White identifies the subject. Each eligible run reserves two inside and two outside addresses. One pair exchanges local subject and background colours on a right beat and the other on a left beat. Both rest between beats. A connected component sets the initial delay with small variations along its height. Narrow or crowded runs stay still. The edges and the core are protected from the lighting pass. The 97-tick motion uses a static background. Author occlusion masks where other subjects cross. This exercise draws on the stencil technique described in [Mark Ferrari’s interview](https://www.effectgames.com/effect/article-Q_A_with_Mark_J_Ferrari.html).

The [native contract](../../blood-native/#long-form-packs) keeps 384 poses per track. A day-long track can hold a pose for 225 seconds. This is a recurring score, with no audio, event editor, wall-clock synchronization or automatic video understanding. True-colour tint retains detail in the plate at 8 bits per channel. HDR is outside this experiment.

## Checks and measurements

```sh
python3 experiments/longform/check.py "$PLAYER"
python3 experiments/longform/check.py "$PLAYER" --inject  # expected failure at tick 1
# With Node 24, Playwright and CHROME pointing at hardware Chromium under Wayland
node web/compare.cjs --long experiments/longform/demo.qfp.gz
```

The native controls encode pose numbers as colours, reject seven malformed packs and check a synthetic plate with 1,238,400 distinct RGB values. The lighthouse checks cover 4,288 edge addresses and 23,891 interior pixels. CPU and WebGL readbacks agreed on ticks 0–384, five distant seeks and the return to zero. Twelve native seeks agreed with the browser. The browser test requires a hardware renderer.

On the workstation the medians of three 384-draw native runs were 2.76 ms for median composition and 3.70 ms for p95. One Chromium run measured 5.8 ms median for Wasm and Canvas submission and 0.2 ms for WebGL2 with one-pixel synchronization on an RTX 3090. The workloads and timing boundaries differ. None measures display scanout, energy or the relative cost of hardware video decoding.
