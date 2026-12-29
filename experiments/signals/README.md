# Loop desk · import, revise and deliver

[Build a living painting from a locked-off shot](FALLS.md) to let currents drift independently on native Blood clocks.

[Open the workflow](REEL.md) to turn a timed excerpt into an offline editor. Pick a region, compare fits against the footage, paint still edges, revise its clock and export a standalone browser player, native QFP2 or lossless video. The earlier command-line studies follow below.

# From a clip to shared colour curves

A stripe travelling across a wall and a light pulsing in place can both reduce to the same RGB curve with a different starting phase at each pixel. This experiment fits that representation directly to video. It recovers no object boundaries or hidden surfaces. Editing one curve changes all pixels assigned to it, even if they depict unrelated objects.

## Try it

Run from the repository root with Python 3, NumPy and FFmpeg on PATH. Use a local clip you can decode and reuse. This example generates four seconds of moving test patterns and writes a new pack in a temporary directory.

```sh
export OPENBLAS_NUM_THREADS=1
work=$(mktemp -d)
ffmpeg -v error -f lavfi -i testsrc2=size=344x144:rate=24:duration=4 -c:v ffv1 "$work/demo.mkv"
python3 experiments/signals/convert.py "$work/demo.mkv" "$work/demo.qfp.gz" --seconds 4 --curves 16
player=$(nix build --no-link --print-out-paths)/bin/phasepaint
PP_PACK_DIR="$work" "$player" --check
PP_PACK_DIR="$work" "$player"
```

The first requested seconds are retimed to 384 ticks, or **32 seconds** in the regular player. Short inputs fail. Choose the endpoints yourself. No audio, seam repair or playback speed metadata is included. FFmpeg fits the picture into 172 × 72 with black padding. Each cell expands to a 10 × 10 square on the native plate. All reported errors use the **resampled** RGB input. Detail lost during resizing or retiming costs nothing in these scores.

## Fine phase

Use `--phases 96` or `--phases 384` on convert.py for travelling edges. The default is 16. The resolution must divide the trace length in steps of 16 and the product of curves and phases is capped at 16,384. The regional adaptive compiler accepts the same option and keeps the lower-cost candidate per region, subject to the native bank budget. Its phase count must divide `--frames`. The whole-clip compiler also accepts `--shared` for the experimental QFP2 transport. See [measurements](../directions/) before using it.

## Fit

Each grid cell contributes a vector of 384 RGB samples. A native key chooses one of 1–256 learned curves and one of 16 circular shifts in multiples of 24 ticks. At tick `t`, bank `t % 24` supplies the substep and the low four key bits add to `floor(t / 24)` modulo 16. These are ordinary QFP2 tables. No player changes or training data are required.

1. Skip constant pixels. Seed curves from up to 1,024 randomly sampled moving cells, adding the trace with the largest remaining squared error each time.
2. Assign each sample to the closest curve and phase by RGB squared distance. Undo its shift and average the aligned samples in each group. Repeat up to six times.
3. Round to bytes, reassign the full grid and leave a cell on its static mean colour whenever that is at least as accurate. A fully static pack can be dumped but fails the player's movement check.

This is a local fit. The sample can miss small highlights. More curves increase search time and can encode more accidental noise. A useful next test would compare a translating sprite against the bar below at matched pack size.

## Evidence

```sh
python3 experiments/signals/check.py --player "$player"
python3 experiments/signals/check.py --player "$player" --inject  # expected failure at tick 383
```

The check compares fixed and rotating assignments with the same two-curve budget and static fallback. On each identical generated input it reports retained RGB and change error, actual QFP pack bytes, fit time and pack time for both modes. These timings are observational and have no pass/fail threshold. The striped positive control requires rotation to recover the source exactly; independent RGB noise is the negative control and must remain poorly reconstructed. It also round-trips the stripes through FFV1, rejects a request longer than the clip, compares seven independent native seeks byte for byte with the original pattern, and dumps a still pack. Injection changes the first cell's phase. Omit `--player` for the NumPy controls alone.

| Input | Fixed RMSE | Rotating RMSE | Reduction vs still | Change RMSE | Rotating pack bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Two striped pulses in 16 phases | 57.895 | 0 | 100% | 0 | 28,163 |
| Four-cell white bar moving across black | 38.005 | 25.741 | 55.14% | 17.815 | 38,074 |
| Grey level 20 switching to 230 | 0 | 0 | 100% | 0 | 13,632 |
| Independent random RGB | 73.774 | 73.731 | 0.15% | 104.388 | 125,501 |

RMSE is per channel on a 0–255 scale. Reduction measures the drop in mean squared error against a rounded temporal mean per pixel. Change RMSE compares successive RGB differences, including wrap. The last three columns use rotating assignments. Values are one run with NumPy 2.5.4. Compression and numerical ties can vary.

The bar's arrival time varies across 172 columns. Two curves offer at most 32 distinct timings. Rotation helps appearance more than motion here, with change RMSE only improving from 18.375 to 17.815. Noise buys almost nothing. The cut is exact and still jumps 210 levels at wrap, reported as `wrap_mae`. A small reconstruction error says little about whether the result makes a good loop.

The four-second FFmpeg example above with 16 curves gave RGB RMSE 38.958, change RMSE 14.658, 39.91% reduction against the still and an 84,499-byte pack. It passed the native movement and replay check. These synthetic controls establish representational limits. The natural camera comparison below adds a separate clip. Artist review remains open.

## Choose a representation per region

[Adaptive compiler](adaptive.py) keeps the source grid centred on the 1720 × 720 plate. Use NumPy, FFmpeg and ffprobe with a local clip you can reuse. Choose fresh output paths. From the repository root run

```sh
export OPENBLAS_NUM_THREADS=1
work=$(mktemp -d)
player="$(nix build --no-link --print-out-paths)/bin/phasepaint"
python3 experiments/signals/check_adaptive.py --player "$player"
python3 experiments/signals/adaptive.py "$clip" "$work/demo.qfp.gz" \
  --seconds 3.2 --frames 32 --tile 64 --curves 16 --penalty 1 \
  --raw "$work/reconstruction.rgb" --player "$player"
```

Set `clip` to the input path. FFmpeg samples the first requested interval at a constant rate without audio or rotation metadata. The optional raw output is RGB24 at the source dimensions before clock remapping. The optional player check compares each distinct source time against a full native frame including padding. JSON reports regional decisions, actual packed size, RGB RMSE and RMSE of successive RGB changes including wrap.

For each square tile and its clipped edges the candidates are

- **Still** uses a rounded temporal mean.
- **Exact** stores each distinct changing RGB history once, packing independent columns into palette banks. This option is available when the dictionary fits the region budget.
- **Cycle** learns curves with 16 starting phases. The curve count is bounded by --curves and the available track capacity.
- **Rank2** projects centred RGB histories onto two principal components, quantises their coordinates into at most twice the curve budget and bakes the resulting histories into palette tables. After byte rounding and clipping, it reassigns each history against the actual stored templates so the selected key minimizes RGB error for that palette.
- **Motion** finds integer circular translations by FFT correlation, including diagonal shifts. It splits wrapped samples into bounded LIFT spans within the region. Candidate paths are checked against the native path limit.

Each candidate pays RGB mean squared error plus one quarter of change mean squared error, plus --penalty times estimated compressed bytes per tile pixel. Local DEFLATE estimates omit shared headers, expanded clocks and interactions across tiles. Increasing the penalty favours smaller local descriptions. Actual total size can change differently. The winning tiles share tracks when their clocks and palette capacities permit. No new playback operations are needed.

The [32-frame control](check_adaptive.py) uses five original 32 × 32 regions. Its still pattern, three exact histories, phase pattern and translated texture reconstructed exactly at both settings. Only the changing light varied. The Rank2 assignment regression also checks a deterministic quantization edge case, an exactly representable pair of phase-offset pulses, and a one-centre noise control that must retain nonzero residual error. A separate motion check covers a diagonal translated texture and unrelated random frames.

The same check now covers cut fallback and static fallback directly. A generated 32-frame tile cuts from a translating bar to unrelated random frames. With a two-curve budget, Exact has zero RMSE, Cycle has 65.89 RGB RMSE, and the chooser selects Exact even though its local estimate is 13,769 bytes versus 217 for Cycle. A no-cut 128 ± 8 periodic light control selects Cycle at 167 bytes (zero RMSE), instead of Exact at 235 bytes. In the 384-tick fitter, the same low-amplitude motion with per-cell phases tracks all 1,024 cells using eight curves at zero RGB and change RMSE; a static control tracks none. These controls check that a cut can retain exact histories when they materially improve the reconstruction, while small real motion survives the static-mean fallback and regular motion still gets the compact representation. They are generated fixtures, not a general scene-cut detector or a claim about all footage.

| Penalty | Light method | Whole pack bytes | RGB RMSE | Change RMSE |
| ---: | --- | ---: | ---: | ---: |
| 1 | Exact | 50,286 | 0 | 0 |
| 5 | Rank2 | 15,016 | 3.866 | 1.154 |

Both settings used four curves per region. The smaller pack matched the native frame CRCs on Wasm and WebGL2 for all 384 ticks. Tests also cover 81 regions sharing a single clock and a deliberately corrupted expected pixel.

For a direct representation comparison on the same 32 × 32 independent-light tile, the exact history dictionary used 32,629 estimated compressed bytes with zero RGB and change error. The four-curve cycle used 1,443 estimated compressed bytes (22.6× smaller), with RGB RMSE 10.60 and change RMSE 3.49. These are local DEFLATE estimates for the tile payload, not whole-pack sizes. The whole-pack 50,286 versus 15,016-byte control above changes the penalty and selects **rank2** for the light tile; it is not an exact-versus-cycle measurement.

Use 16 to 384 samples in multiples of 16, up to 32 million pixel samples, tiles of 8 to 256 pixels and up to 4096 regions. The 32-second score repeats the closest feasible integer number of loops. A 3.2-second clip sampled at 32 frames repeats ten times. The 12 Hz clock can introduce uneven holds. Complex selections can exceed the existing 64-track, 4096-path or 32 MiB decoded limits and fail explicitly. Tile edges can be conspicuous, particularly for objects crossing a boundary. Review the rendered loop before using it.

## Natural camera comparison

The first 3.2 seconds of [Tiny Water Fall-HD](https://commons.wikimedia.org/wiki/File:Tiny_Water_Fall-HD.ogv) by leeroy LIFEOFVIDS (CC0 / CC BY 3.0) provide a moving-water control. [camera.py](camera.py) converts the same 32 RGB samples at 10 fps into both formats. It checks every reconstructed source frame by native seek and runs the full native replay test. The adaptive compiler used the default penalty, 16 curves and tiles of 64 or 96 pixels respectively. The comparison uses single-threaded libx264rgb, medium preset and raw H.264, searching integer CRFs for a nearby byte count. Both errors use RGB units out of 255. Change error measures differences across the 31 consecutive transitions without wrap.

| Grid | Representation | Bytes | RGB RMSE | Change RMSE |
| --- | --- | ---: | ---: | ---: |
| 320 × 180 | Phasepaint | 179,412 | 12.47 | 17.00 |
| 320 × 180 | H.264 CRF 29 | 183,306 | 5.74 | 6.38 |
| 640 × 360 | Phasepaint | 582,396 | 13.06 | 17.73 |
| 640 × 360 | H.264 CRF 29 | 560,206 | 4.67 | 5.29 |

For this clip H.264 kept substantially more detail at similar size. The smaller grid selected seven still and eight cycle regions, the larger twelve still and sixteen cycle regions. Neither selected a spatial trajectory. The repeating QFP2 score has a fixed 1720 × 720 canvas and a quantised 12 Hz clock. Errors exclude padding and cadence. No decoding time, energy or artistic preference follows from these numbers. One camera clip cannot establish codec performance in general.

Reproduce from the repository root with NumPy and FFmpeg including libx264rgb. Measurements used FFmpeg 9.0.2. The source and outputs stay in scratch.

```sh
work=$(mktemp -d)
curl -fLsS https://upload.wikimedia.org/wikipedia/commons/3/3d/Tiny_Water_Fall-HD.ogv -o "$work/source.ogv"
echo "139dd598202a51685835b024644f2738760aa5dd8c556d3ce7da82fa6f47322c  $work/source.ogv" | sha256sum -c -
player="$(nix build --no-link --print-out-paths)/bin/phasepaint"
OPENBLAS_NUM_THREADS=2 python3 experiments/signals/camera.py "$work/source.ogv" "$work" "$player"
```
