# One painting, seven clocks

[Play the lighthouse study](https://bayleafwalker.github.io/phasepaint/web/?long&gpu). Pause and use **Skip 1 hour** a few times. The distant sky changes while short reflections keep their own rhythm. This variation on *The Passing Light* uses the original plate with a new score. It occupies 890,875 bytes whether playback lasts ten minutes or ten days. The clocks repeat, and their combined period can be much longer than any individual cycle. This does not imply a unique image on every tick.

From the Phasepaint root on x86-64 Linux, use the bundled score directly.

```sh
export PLAYER="$(nix build --no-link --print-out-paths)/bin/phasepaint"
export PP_PACK_DIR="$PWD/experiments/longform"
"$PLAYER" --check
"$PLAYER"
```

## All-time review

[Phase studies](../directions/) documents the exact maximum and native replay. Run `python3 experiments/longform/alltime.py "$PLAYER"` to solve and verify the shipped study. The shorter native command `PP_PACK_DIR="$PWD/experiments/longform" "$PLAYER" --check demo 22651945407000` checks the witness directly.

## From a still

With Python, NumPy, Pillow and SciPy installed, supply an opaque 1720 × 720 PNG. The compiler runs offline and writes a new file. No model or Python code runs during playback.

```sh
work=$(mktemp -d)
python3 experiments/longform/paint.py demo.png "$work/demo.qfp.gz" --cove
PP_PACK_DIR="$work" "$PLAYER"
```

New builds search near the fast target periods and use 95, 158 and 377. Add `--ticks 96 156 372 913 43200 1036800` to reproduce the shipped timing. Omit `--cove` for automatic lighting on another painting. A deterministic k-means fit groups colours on a sample and assigns every pixel. Distance to the region boundary softens the effect. Each connected highlight receives a single phase, so the sun stays intact. A regression check caught a stripe across the sun at tick zero with the earlier row-based assignment. Equivalent palette steps share a key so a held light can skip a redraw. Handwritten rules assign tint, pulse and period by brightness rank. Use `--ticks 96 156 372 913 43200 1036800` to change those periods, in ticks at 12 Hz. This method can group unrelated objects. It proposes illumination and cannot infer a plausible story or hidden geometry.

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

On the workstation the medians of three 384-draw native runs were 1.71 ms for median composition and 7.29 ms for p95. One Chromium run measured 5.3 ms median for Wasm and Canvas submission and 1.2 ms for WebGL2 with one-pixel synchronization on an RTX 3090. The workloads and timing boundaries differ. None measures display scanout, energy or the relative cost of hardware video decoding.

## Recover independent rhythms from a short local clip

Use a local video you can reuse, with FFmpeg on PATH. The tool reads the visual stream only. It samples 12 seconds by default. Choose 36–1,152 ticks using `--ticks`. For a supported period there must be at least three repeats in the sample.

```sh
work=$(mktemp -d)
python3 experiments/longform/recover.py input.mkv "$work/demo.qfp.gz"
PP_PACK_DIR="$work" "$PLAYER"
python3 experiments/longform/check_recover.py "$PLAYER"
python3 experiments/longform/check_recover.py "$PLAYER" --inject  # fails at 155
```

For each of 172 × 72 cells the compiler uses a zero-padded real FFT to measure how closely the RGB trace agrees with itself after each candidate delay. It compares only the overlapping samples. It picks the shortest near-best delay from 2 to 384 ticks, then folds the trace by that delay. A slow fade passed the first test because adjacent samples were similar. Requiring the folded template to explain at least 95% of the observed variation rejected it. This is a conservative periodicity heuristic. It misses weak signals, noninteger periods and combinations whose shared cycle falls outside the sample.

Equal RGB sequences share a dictionary entry. Each selected period gets independent tracks. Unexplained or over-budget cells hold their temporal mean. Playback expands each cell to a 10 × 10 square. This loses fine detail. The report lists period and coverage in cells, including how many were held. If nothing qualifies the compiler stops.

On a synthetic FFV1 study with a sliding band, a blinking area and a changing light, the detector recovered 13, 17 and 31 ticks from 144 samples without period hints. Native playback matched seven withheld frames and four later computed poses exactly. The pack occupied 23,480 bytes. Noise, a constant field and a one-way ramp produced no cycles. This is a controlled test of periodic material. A natural camera clip remains a much harder problem, as the [waterfall comparison](../signals/#natural-camera-comparison) shows.

## Cost of identical pixels

Run `python3 experiments/longform/cost.py "$PLAYER"` with FFmpeg and libx264rgb. The control encodes 384 consecutive native frames as lossless RGB H.264 at 12 Hz with the medium preset. It verifies all 1,902,182,400 decoded RGBA bytes by stream length and SHA-256 before timing. Pass `--inject` to invert the decoded picture and force a mismatch. Passthrough timing prevents FFmpeg from adding output frames.

| First 32 seconds of the light study | Stored bytes | Median process CPU seconds |
| --- | ---: | ---: |
| Phasepaint painting and score | 890,875 | 0.731 |
| Lossless H.264 video | 10,735,242 | 2.095 |

Three fresh processes per path, single-thread software video decoding, both writing RGBA to the null device. Times include loading, runtime startup and output conversion. They exclude authoring, encoding, audio, presentation and energy. These numbers compare a painting to video generated from that painting. The video covers just the opening 32 seconds. The score continues indefinitely at the same size. Results do not compare against a short video played on repeat, lossy streaming codecs or hardware decoding.
