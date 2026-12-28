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

The check compares fixed and rotating assignments with the same two-curve budget and static fallback. It also round-trips the stripes through FFV1, rejects a request longer than the clip, compares seven independent native seeks byte for byte with the original pattern, and dumps a still pack. Injection changes the first cell's phase. Omit `--player` for the NumPy controls alone.

| Input | Fixed RMSE | Rotating RMSE | Reduction vs still | Change RMSE | Rotating pack bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Two striped pulses in 16 phases | 57.895 | 0 | 100% | 0 | 28,163 |
| Four-cell white bar moving across black | 38.005 | 25.741 | 55.14% | 17.815 | 38,074 |
| Grey level 20 switching to 230 | 0 | 0 | 100% | 0 | 13,632 |
| Independent random RGB | 73.774 | 73.731 | 0.15% | 104.388 | 125,501 |

RMSE is per channel on a 0–255 scale. Reduction measures the drop in mean squared error against a rounded temporal mean per pixel. Change RMSE compares successive RGB differences, including wrap. The last three columns use rotating assignments. Values are one run with NumPy 2.5.4. Compression and numerical ties can vary.

The bar's arrival time varies across 172 columns. Two curves offer at most 32 distinct timings. Rotation helps appearance more than motion here, with change RMSE only improving from 18.375 to 17.815. Noise buys almost nothing. The cut is exact and still jumps 210 levels at wrap, reported as `wrap_mae`. A small reconstruction error says little about whether the result makes a good loop.

The four-second FFmpeg example above with 16 curves gave RGB RMSE 38.958, change RMSE 14.658, 39.91% reduction against the still and an 84,499-byte pack. It passed the native movement and replay check. These synthetic controls establish representational limits. Natural footage and artist review remain untested.
