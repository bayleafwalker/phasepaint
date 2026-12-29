# Phase studies

[Play the studies](https://bayleafwalker.github.io/phasepaint/experiments/directions/) · [Fitter](../signals/) · [Long clocks](../longform/)

The painting selector runs actual QFP files through the Blood WebAssembly player. Download a study as `demo.qfp.gz` and set `PP_PACK_DIR` to its directory for the native player. The neighbourhood and alignment diagrams below the painting use JavaScript. No server inference, account or model weights are required for viewing.

## What changed

### 1. Travelling colour

At 384 stored times a 16-position key can start only every 24 ticks. The compiler now splits a finer starting position into whole native steps and a residual offset. It rotates only the curves that need a residual. At playback a pixel still reads one entry. When a dictionary crosses 256 native curves the compiler splits it into disjoint tracks.

These are new runs with the existing sampled fitter, including the static fallback. The mixed source is four seconds of FFmpeg testsrc2 at 24 Hz, resampled to 384 ticks. Error is per-channel RGB RMSE at 172 × 72.

| Source | Learned curves | Phases | RMSE | Ordinary gzip bytes | Kind-6 gzip bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Bar | 2 | 16 | 25.741 | 38,083 | 38,083 |
| Bar | 2 | 96 | 10.759 | 38,468 | 53,974 |
| Bar | 2 | 384 | 0 | 38,609 | 50,345 |
| Mixed | 16 | 16 | 38.958 | 84,513 | 84,513 |
| Mixed | 16 | 96 | 35.345 | 86,121 | 110,296 |
| Mixed | 16 | 384 | 35.345 | 86,121 | 110,296 |
| Mixed | 48 | 16 | 34.530 | 90,531 | 90,531 |
| Mixed | 48 | 96 | 30.057 | 95,244 | 118,985 |

More phase positions resolved the mixed moving edge when paired with 48 learned curves: RMSE fell from 34.530 at 16 phases to 30.057 at 96. The 48-curve, 384-phase candidate is outside this fitter's 16,384-start limit (18,432 candidates), so it was not measured. At 42 curves, 96 and 384 phases both scored 30.909. At 16 curves, the fitter's assignment vectors differ, but both settings lower to byte-identical packs (RMSE 35.345); this is an output plateau for this run, not evidence that finer phase resolution generally cannot help. The mixed scene also benefited from a larger vocabulary of curves. Kind 6 reduces raw dictionary bytes, but delivered size depends on the compressor settings. The optional QFP2 kind 6 implements sharing in transport. Decoding expands each reference before Blood validates the resulting tables. It saves no runtime RAM. Older readers reject this block.

The size comparison measures the complete gzip file and the decompressed QFP2 stream from the same fitted dictionary. On the mixed 48-curve, 96-phase case, kind 6 reduced the raw stream from 11,192,444 to 10,874,752 bytes by reducing dictionary payload from 391,680 to 73,728 bytes. It added five 8-byte references and split one track into six. Total offset-delta and address payload lengths stayed at 3,896,000 and 1,948,000 bytes, but their contents were split across those tracks. At Python gzip's default level 6, the file grew from 95,244 to 118,985 bytes. A direct recompression of those same QFP2 streams at levels 1–9 gives ordinary/kind-6 sizes (bytes): 1: 270,032/266,684; 2: 265,036/263,753; 3: 255,368/246,701; 4: 338,974/360,959; 5: 161,722/185,590; 6: 95,244/118,985; 7: 94,523/115,061; 8: 91,508/106,326; 9: 89,457/105,827. So kind 6 wins at levels 1–3 and loses at 4–9 on this fit. Zstandard's default level also favored ordinary (72,879 vs 84,452 bytes). The bar's 2-curve, 96-phase case at the packer's gzip setting shows the same direction: raw stream shrank 15,100 bytes while gzip grew 15,506 bytes. These measurements do not establish a universal winner across dictionaries or compressors.

Ordered phase dithering is checked on a synthetic 4 × 4 tile at a constant quarter-bin offset. It balances the two neighbouring phase choices and reduces mean signed phase error from 0.0982 radians with nearest rounding to below 10⁻¹² radians. That isolates the quantizer's spatial bias; image-level RMSE and perceptual improvement have not been measured here.

### 2. A frame beyond the opening loop

[The all-time analysis](../longform/alltime.py) obtains exact upper bounds and witnesses for the shipped seven-clock study. Each owned pixel follows one clock. Count local changes, group clocks with common factors, and retain only compatible residues when combining scores. A component is either enumerated over its full period or split into two fully enumerated sides; generalized CRT combines only compatible residues. For packs over 20 clocks, a bounded deterministic split is tried. If no split fits the budget, the solver raises instead of returning a partial bound. A seeded 21-clock split is checked against all 30 joint ticks, and an unsplittable 21-clock case is required to fail. The witness need not be the earliest maximizing tick. The browser's Previous/Next long clock event controls jump to the nearest scheduled 384-phase boundary on the 43,200- and 1,036,800-tick clocks; a boundary can leave the rendered pixels unchanged.

| Quantity | Maximum | Witness tick |
| --- | ---: | ---: |
| Visible changes in ticks 1–384 | 280,962 | 356 |
| Visible changes across the 37,003,478,054,400-tick period | 503,619 | 22,651,945,407,000 |
| Scheduled tiles | 1,620 of 1,620 | 22,651,945,407,000 |
| Sequential track writes, including held overlapping tracks | 1,202,215 | 2,635,859,812,500 |
| Pixels with a weighted RGB luma change of at least 8 levels | 574 | 20,218,395,225,600 |

Seven native before/after counts agreed. The native transition check also compared incremental composition with fresh composition and checked tile coverage. These metrics have different maxima. None bounds wall-clock frame time. The solver depends on static final ownership in this fixture and excludes sprite occlusion, arbitrary displacement and chance events.

The separate [abrupt-reversal diagnostic](../longform/flash.py) found zero pixels with more than three overlapping qualifying reversals in any 12-tick window. It counts only adjacent opposing jumps of at least 0.1 in linearized relative luminance with a darker state below 0.8. Held frames can hide slower reversals from this test. It excludes red flashes and spatial patterns. [EA IRIS](https://github.com/electronicarts/IRIS/tree/6b901dee2a3c9f1f22f2ac3848154e9dc8853f48) reported zero luminance or red flash failures on the **opening 384 frames only**, with pattern analysis disabled. A synthetic alternating control failed both diagnostics. Neither result certifies photosensitivity safety or accessibility compliance.

### 3. Simulated light

[Sunlight](sunlight.py) projects each surface normal onto the plane of a moving light. Its angle selects the starting phase and its projected length selects the amplitude. Sixteen amplitudes on 200,000 seeded normals gave RMS shading errors of 13.527, 4.521, 3.785 and 3.114 levels at 16, 64, 96 and 384 phases. The analytic test covers sunrise to sunset before byte rounding. It assumes diffuse shading with constant light colour and no cast shadows.

The lighthouse variation uses [Marigold Normals v1-1](https://huggingface.co/prs-eth/marigold-normals-v1-1) offline. The arch opening, headlands and tower faces separate well in the normal field. In the native player the left and right rock faces brighten at different hours. The painted sun, windows and reflection remain fixed. A production version needs separate emissive and water masks. The model weights are excluded and have their own licence.

[Travelling waves](waves.py) bakes a periodic simulation into one-clock curves. Two waves at sixteen curves and sixteen phases scored 3.553 RMSE. The pilot's coarse two-clock alternative scored 6.23. No two-clock opcode was added.

### 4. Phase from the painting

[Texture](texture.py) extracts oriented complex frequency bands and selects a locally energetic band per pixel. The phase supplies timing, and its magnitude supplies the swing around a clustered base colour. A 24 × 16 table evaluates 384 poses. The public water study activates 408,080 of 413,178 selected pixels. The cloud study activates 61,182 of 64,355. The eroded cloud core retains 42,858 samples. Selection coverage and perceived displacement differ.

At native size the violet cloud interiors soften and shimmer. The outer contours stay fixed. Water picks up movement between the painted strokes, while breaking foam still needs authored displacement. [Tracking](track.py) compares high-pass native frames at ticks 43 and 139 along each chosen direction. In the first cloud trial the peak stayed at zero. Broader diagonal bands moved it to 5.83 pixels (correlation 0.644 versus 0.368 at zero, 780 samples). Water peaked at 2.33 pixels (0.650 versus 0.352 at zero, 40,618 samples). Both self-comparisons peaked at zero. These are apparent shifts within eroded masks at one time pair. They do not measure transport of whole objects.

`inverse_phase_shift` in [Texture](texture.py) directly checks the inverse slope, `shift = -phase_delta × wavelength / 2π`, over an energetic eroded interior. On a synthetic 16 px sinusoid translated by 3 px, it recovered 3 px with coherence above 0.98; a 3 px shift perpendicular to the grating returned zero. The estimate is wrapped to half a wavelength and reports coherence so mixed or weak phase changes can be rejected. This validates phase-to-shift arithmetic on a controlled band, not optical flow on the painted water or clouds.

### 5. Chance at an absolute time

[Chance](chance.mjs) mixes a stable seed with both words of an unsigned 64-bit epoch. The same seed and epoch always return the same choice. The underlying 32-bit mixer agreed across JavaScript, Blood Wasm, Rust Wasm and GLSL for 2,097,152 input pairs. A bit flip at input 57 fails the check. Finite outputs can repeat. The Orchard uses this for reader attendance on successive evenings. The demo hashes windows independently. Keep these events out of periodic maximum proofs.

### 6. Choosing periods

The [search](periods.py) checks whole ticks within 3% of the three targets. A near return puts every phase within 1/32 cycle of its origin after at least one shortest period. At 12 Hz the shipped 96/156/372 returns after 17,473 ticks, nearby primes after 11,928 and 95/158/377 after 47,878. That last result is 66.5 minutes. The test measures phase alignment. Viewer perception remains untested. New long-form CLI builds search by default. Explicit periods preserve old scores.

## Reproduce

From the repository root, use Python with NumPy, Pillow and SciPy, FFmpeg, Node 24, Playwright and Chromium. Set CHROME to the Chromium executable. The mixer additionally needs Blood 0.0.25, Clang, wasm-ld and Rust with the wasm32-unknown-unknown target.

```sh
export PLAYER="$(nix build --no-link --print-out-paths .#blood)/bin/phasepaint"
export OPENBLAS_NUM_THREADS=1
python3 experiments/signals/check_phase.py
python3 experiments/signals/check_shared.py
python3 experiments/directions/compare_sizes.py --player "$PLAYER"
python3 experiments/signals/mixed.py
python3 experiments/signals/check_adaptive.py --player "$PLAYER"
python3 -m unittest discover -s experiments/directions
python3 -m unittest discover -s experiments/longform
python3 experiments/longform/alltime.py "$PLAYER"
PP_PACK_DIR="$PWD/experiments/longform" "$PLAYER" --check demo 22651945407000
python3 experiments/longform/flash.py
python3 experiments/directions/periods.py
python3 experiments/directions/track.py
node --test experiments/directions/chance.test.mjs
sh experiments/directions/mix.sh
node experiments/directions/check.cjs
```

The two deliberate failures are `sh experiments/directions/mix.sh --inject` and `python3 experiments/longform/flash.py --inject`. The latter runs numerically without displaying flashes. For the independent IRIS comparison, pipe the native `--stream demo` with the long-form pack into FFmpeg as 1720 × 720 RGBA at 12 fps, encode lossless FFV1 in BGR0, and run IrisApp with `-j 1 -v /absolute/path/to/clip.mkv -p 0`.

`python3 experiments/directions/build.py` regenerates the bar, dunes, cloud and water studies. The model-assisted variation is separate. Use a local copy of Marigold Normals at revision `09cfdd258cb281fa006cf1afcd2284376d16687d` with fp16 safetensors, Diffusers 0.35.2, Transformers 4.57.3, Accelerate 1.10.1 and CPU PyTorch 2.8.0. The inference script has no network fallback.

```sh
work=$(mktemp -d)
python3 experiments/directions/estimate.py "$MODEL" demo.png "$work/normals.npy"
python3 experiments/directions/relight.py demo.png "$work/normals.npy" "$work/demo.qfp.gz"
PP_PACK_DIR="$work" "$PLAYER"
```

See the [shared-index comparison](BASELINE.md) for a small approximation of Javid and Mould's published video method. No new motion-prediction network was trained.

## The colour of a day

[Scrub the Orchard](https://bayleafwalker.github.io/phasepaint/experiments/directions/orchard.html) · [Native clear-day pack](orchard.qfp.gz)

Hold the sky at twilight and watch the water. Move the sun while the waves
run. The Blood kernel blends the nearest two of twelve day keys within each
row, then cycles that row. A pixel still looks up one address. Precipitation
occupies spare cells in dry inks. A stable hash chooses a daily sky, or the
viewer can choose clear, storm or snow. The three weather sets share the
860 × 360 ink map. The default compressed painting takes 158,998 bytes.

The study compares three ways of assigning 190 dry inks. These RGB errors
use only dry pixels at the twelve clear keys used to fit the painting.
Lower is closer to the captured plate. They tell us little about unseen
hours, precipitation or whether a wave reads well in motion.

| Grouping | Day RMSE | Noon RMSE |
| --- | ---: | ---: |
| Noon colour | 7.277 | 4.719 |
| 38 noon colours split into five light-arrival groups each | 8.597 | 8.564 |
| Full colour history | 4.982 | 5.660 |

History wins across this day. The arrival experiment gives siblings the same
noon colour, sacrificing noon detail with that reduced vocabulary. Keep it
for direct control over when light reaches neighbouring patches. The
separate relief test traces terrain shadows. In water, ordered phase rounding
preserves smoother travel. Interleaving independent clocks can leave a
diagonal weave at close range. Inspect both at the painted grid.

The frame clock uses integer milliseconds and rounds to the final smooth
colour interpolation coordinate. The [scene lab](../living/) selects held
poses with exact ratios. The native comparison bakes 384 samples of a clear
32-second day at 12 Hz and doubles each logical pixel to 1720 × 720.
The sun and moon share a fixed opening to avoid ghost discs. The moving sky
geometry, zoom and planted lights remain in [Tidebook](../tidebook/).

Rebuild from this directory using Blood, Node 24, Playwright with a
WebGL-capable Chromium in `CHROME`, and Python with NumPy, Pillow and SciPy.
Capture uses the project's own painting with the celestial positions pinned.
Graphics drivers can vary the source samples.

```sh
sh bank.sh
work=$(mktemp -d)
node capture.cjs "$work/keys"
python daylight.py "$work/keys" orchard.day.gz
python measure_day.py "$work/keys"
node export-day.mjs "$work/orchard.qfp.gz"
node --test bank.test.mjs
node check-day.cjs
python -m unittest discover -p 'test_*.py'
```
