# Loop desk

Turn a recurring shot into an editable, offline HTML file. The editor keeps lossless RGB samples and the fitted alternatives for each region. Changing a clock, painting a hold or switching a fit reuses the saved packets. Reopening a revision needs only a browser with DecompressionStream and BigInt. Open trusted files only, since the HTML includes executable code.

## Sample a living painting directly

The `blood` command opens an opaque LFB1 program or its [LFD1 transport](../../blood-native/transport/) through the native player.
It reads the authored crop at samples 0, stride, twice stride and so on.
The revision records the source pack digest, sample rate and stride. It
keeps the original pixels for local revision even if the fitted option
loses motion. No intermediate video or media decoder is involved.

```sh
player="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
work="$(mktemp -d)"
python3 experiments/signals/reel.py blood experiments/living/ferry/last-ferry.qfp.gz \
  "$work/loop.html" --player "$player" --frames 96 --stride 12 --penalty 240 \
  --marks studio/ferry-marks.json
python3 experiments/signals/check_capture.py "$player"
```

This selection takes one eight-second crossing from the 144 Hz Ferry
program at 12 samples per second. The deliberately strong storage penalty
makes loss visible. Recovering 50% of the ranked patches within **Ferry
crossing** reduced change RMSE from 11.945 to 4.13. Full restoration brought
it to zero there and took the browser player from 54,813 to 64,171 bytes.
The measured revision exported to 67,512 native bytes and matched all 96
poses. Other regions still have their own error.

The clip duration rounds to the nearest millisecond. Inspect the seam
before committing to a loop. The original LFB remains the editable source
for independent clock periods, layers and events. The capture records
sampled pixels only.

## Make a shot

From the repository root with Python 3, NumPy, FFmpeg and ffprobe on PATH, generate a synthetic test card and take a 3.2-second excerpt starting at 400 ms. All output paths should be fresh.

```sh
export OPENBLAS_NUM_THREADS=1
work=$(mktemp -d)
reel=experiments/signals/reel.py
ffmpeg -v error -f lavfi -i testsrc2=size=256x112:rate=20:duration=4 \
  -c:v ffv1 "$work/shot.mkv"
python3 "$reel" import "$work/shot.mkv" "$work/study.html" --start 400 --ms 3200
printf '%s\n' "$work/study.html"
```

Open the printed file in Chromium. Click the moving pattern on the right, or use **Region**. The orange outline marks the edit area. Compare **Still** and **Footage** with **Error ×4** enabled. Try **Cycle** or **Rank 2** where present. Set speed to −1× and slide the start frame. A speed of zero freezes the chosen frame. Positive and negative integer speeds keep the edit periodic over the same timeline.

Select **Hold frame 0**, then paint on the revision to keep a border still even as the interior moves. Holds sample the chosen fit at its original frame zero. Use **Show mask** to inspect coverage, **Restore motion** to erase part of a hold or **Undo** to step back. The brush clips to the selected region. Switch back to **Select region** to pick another on the right.

Use **Largest source change** to inspect a possible cut, **Worst motion error** for a missed crossing or occlusion, and **Before seam** then **+1** to see the wrap. A peak can also be intentional motion. Check the image before drawing conclusions. A noisy patch may be worth retaining as footage. Put the original next to a still or rank fit to see how much texture is lost.

**Save revision** downloads `revision.html` including the alternative fits and source samples. Reopen it directly to continue. Undo history is session-local. **Export player** downloads `loop.html` with the selected packets, clocks and masks. Treat it as visible source material even when it omits unused fits. Both files play without a server or model. Retain the original clip separately for a different crop, cadence or audio. The project records the excerpt start and duration in ms and a SHA-256 digest of the decoded RGB samples.

## Recover motion across tile boundaries

Choose **Draw on source**, then drag a rectangle over missing motion in the left canvas. The editor adds a **Detail** landmark and selects it. **Find largest change error** seeks to the worst transition. Choose a **Source detail** percentage and click **Restore in landmark**. Use **Before detail** to see all repairs switched off with the same clocks and holds. **Show detail** marks restored pixels in turquoise. The motion reading always describes the saved edit. The player size comparison includes the embedded reader, base fits, all repair packets and their indexes.

Each rectangle starts its own 4 × 4 grid, clipped to its edges. For each pixel the editor sums squared differences between source and fitted RGB changes across successive samples, excluding wrap and ignoring local timing. It ranks patches by that total and takes the requested fraction of nonzero patches rounded up. Only pixels with lost motion receive the original RGB history. A constant colour bias alone receives no repair. The percentage controls patch count. Pixel counts and byte sizes vary with texture.

Applying another percentage replaces earlier restorations inside that rectangle, including overlaps. **0%** removes them. Held pixels are protected from both operations. **Undo** restores all affected tiles in one step. The landmark stays available in the revision. On playback the detail layer is applied before local speed, offset and frame-zero holds. Changing the fitted method retains the layer until you reapply or clear it. A deliberate retime can still have high measured change error.

The revision stores selected pixel indexes and reuses the source already present. The player includes DEFLATE-compressed RGB for just those indexes in addition to the chosen fit. Use a current browser with CompressionStream for this export. The player size comparison is measured for that browser. Native delivery compiles touched tiles into exact histories for varying pixels, so its cost depends on how many tiles are touched and how many histories can be shared.

## Seek or deliver the revision

Set `edit` to the downloaded revision or player. For an immediate test use the unmodified study.

```sh
edit="$work/study.html"
python3 "$reel" seek "$edit" "$work/frame.ppm" --time 86400000100
python3 "$reel" video "$edit" "$work/loop.mkv"
player="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
python3 "$reel" native "$edit" "$work/demo.qfp.gz" --player "$player"
PP_PACK_DIR="$work" "$player"
```

A timestamp is elapsed time from the excerpt start. Browser and CLI select `floor((ms % duration) × frames / duration)` with integer arithmetic. Playback uses the browser clock and can drop presentation frames. The editor decompresses every alternative on open. The CLI assembles the selected loops in memory before indexing the pose. Neither plays through intervening timestamps. FFV1 stores one lossless RGB loop at the requested rational rate with Matroska timestamp precision. All outputs are silent. Keep audio on the host timeline starting at the excerpt offset. Regional clocks never retime audio.

Native export uses the existing 1720 × 720 black plate, centred source grid and 12 Hz clock. It reports signed speed error as a percentage, positive for faster playback. The closest feasible whole number of repeats fits into 384 ticks. Holds can be uneven. The optional player check compares one native seek for each source pose against the edited grid including padding. **Shift** uses the original plate with retimed LIFT paths. Palette fits reuse their banks with retimed steps. Held or repaired regions, footage and directional synthesis use exact histories of the edited pixels. Large regions or many independent clocks can exhaust the native palette, track, path or decoded size budgets. Use the HTML player or FFV1 in that case, or reimport with smaller tiles for a palette overflow.

## Reading the comparison

The table measures channel RMSE and successive RGB difference RMSE including wrap, before timing and hold edits. The adjacent edited scores include those changes against the original timing. An intentional reversal can score poorly. Seam MAE is the mean absolute last-to-first change. Drift compares first and second half means. A proposed period must match overlapping samples and explain at least 95% of temporal variance after folding. The search covers integer lags up to half the excerpt. Slow trends, partial periods and multiple rhythms can defeat it.

The [adaptive methods](README.md#choose-a-representation-per-region) supply still, exact, cycle, rank and shift candidates where applicable. **Bands** separates two directional Fourier wedges according to the larger absolute spatial frequency axis. Each wedge uses independent circular correlation to find its phase ramp relative to frame zero. The reconstructed sum is rounded, clipped and stored as RGB. This can move texture inside a painted boundary. It cannot reveal hidden paint. **Footage** stores the complete resampled RGB sequence for that tile. Neither retains the input codec stream.

Payload bytes count the actual base64 text of DEFLATE packets, including dense palette indexes or translation paths. The base fit table excludes optional source detail. Hold index lists are counted separately. The download reports the complete standalone size, including metadata, all masks and reader code. Native reports actual gzip bytes. Defaults minimize RGB MSE plus ¼ change MSE plus `--penalty` times payload bytes per pixel. This predicts regional choices for the browser. Shared native costs differ.

Use 16–96 frames in steps of 16, 8–128 pixel square tiles, up to 4096 regions, 4 million pixel samples, 1720 × 720 maximum and at least one millisecond per pose. Defaults are 32 frames, 32-pixel tiles, four curves and penalty 1. FFmpeg samples the first video stream without autorotation. The reported errors exclude resizing or cadence losses upstream. Clock times are sample positions, independent of original variable frame timestamps.

## Reproduce the checks

With the same Python environment, Node 24, Playwright and Chromium available, run

```sh
CHROME="$(command -v chromium)" python3 experiments/signals/check_reel.py --player "$player"
python3 experiments/signals/check_adaptive.py --player "$player"
```

The [synthetic control](check_reel.py) imports after two lead-in frames. [Chromium](check_reel.cjs) reverses and offsets a translation, paints a hold, selects footage, directional bands and rank fits, undoes an edit and downloads both documents offline. All 32 browser poses matched the reopened files, the Python assembly and decoded FFV1. Native seeks matched the same assembly. One run produced a 223,235-byte revision, 34,562-byte standalone player, 328,764-byte FFV1 and 15,090-byte QFP2. The 256 × 112 test card above yielded a 133,838-byte native pack. Sizes depend on tooling and the embedded editor revision.

The original adjacent-frame heuristic called a steady fade a one-frame repeat. The folded variance test now rejects it and random noise while recognizing a 16-frame wave. Other controls cover cuts, a painted diagonal on a clipped tile, short input, invalid edits, existing output, distant timestamps and an injected pixel error. These synthetic controls complement the camera check below. Artist preference, audio sync and real display cadence remain unmeasured.

## Find a lost detail in natural footage

The [waterfall control](README.md#natural-camera-comparison) has a pale stone and moss beside moving water. The [six hand-labelled rectangles](waterfall.json) mark three mostly static details and three moving ones. Use the local source from that comparison, without uploading it. No training is involved. From the repository root, set `source` to the clip path and `player` to the native Blood executable.

```sh
work=$(mktemp -d)
reel=experiments/signals/reel.py
python3 "$reel" import "$source" "$work/study.html" --ms 3200 --width 320 \
  --marks experiments/signals/waterfall.json --penalty 24 --curves 16
python3 "$reel" review "$work/study.html" "$work/before.json"
python3 experiments/signals/check_waterfall.py "$source" "$player"
```

Open the editor and select **Falling water** under **Landmark**. The dashed cyan rectangle spans several tiles. Choose **Find largest change error**. This seeks the transition with the highest mean squared change error inside the rectangle and selects the tile containing its worst pixel. Switch that orange tile to **Footage**. Check the reading, undo and compare, then save the revision. Reopen it and run `review` on the saved HTML to measure the change. Review requires an editable revision with original samples. The standalone player drops unused fits.

Use `--width` to area-downsample before fitting. The working height follows the encoded aspect ratio rounded to the nearest pixel. Mark your own details with a JSON array containing up to 64 objects like `{"name":"Falling water","intent":"motion","rect":[161,97,35,78]}`. Give each rectangle a unique name up to 60 characters using letters, digits, spaces, dots, underscores or hyphens. Rectangles use zero-based working pixels in x, y, width, height order. The `still` and `motion` labels describe the intended effect and leave the fit untouched.

Motion RMS measures successive channel changes, in 8-bit RGB levels. Change RMSE compares those changes against the decoded source samples. They exclude wrap because the source has no recorded transition from the end back to the beginning. The report lists the seam separately and verifies the digest of the source samples.

| 320 × 180, 32 poses | Native gzip bytes | Tracks | Falling water motion RMS | Falling water change RMSE |
| --- | ---: | ---: | ---: | ---: |
| Default fit | 1,677,797 | 13 | 51.54 | 0.00 |
| Compact settings above | 192,962 | 2 | 37.07 | 34.95 |
| One tile restored at frame 8 | 275,122 | 3 | 43.82 | 26.42 |

The native Phasepaint Player matched all 32 edited poses for each delivery. The compact settings held all three labelled rock and moss patches still. Source motion there was under one RMS level. Replacing a single tile improved the falling water while leaving the other five scores unchanged. These observations describe one 3.2-second excerpt. The test does not establish a natural loop period, general camera compression performance or perceptual quality.

### Transfer to other time windows

Use `python3 experiments/signals/check_waterfall.py "$source" "$player" --windows` to repeat the workflow at 0, 4 and 9 seconds. All three 3.2-second windows use the original six rectangles with identical settings. Each independently locates and restores one tile. No frame appears in two windows.

| Start | Transition selected | Change RMSE before → after | Native bytes before → after |
| --- | ---: | ---: | ---: |
| 0 s | 8 | 34.951 → 26.422 | 192,962 → 275,122 |
| 4 s | 12 | 37.004 → 28.132 | 194,666 → 276,675 |
| 9 s | 3 | 34.955 → 26.048 | 191,933 → 273,601 |

The other five rectangles kept their scores. Each default fit reproduced changes in the falling water exactly, so the JSON report leaves the worst transition null. Native verification checked 288 poses across the nine deliveries. All windows are from one locked-off camera. The test leaves camera motion, new locations, zoom and geometry changes open.

### Cost of restoring a rectangle

Run `CHROME="$(command -v chromium)" python3 experiments/signals/check_detail.py "$source" "$player"` with the same local control. The script checks the source digest and keeps the generated camera studies in a temporary directory. It compares the first compact window above at five budgets for the 35 × 78 **Falling water** landmark.

| Patches | Restored pixels | Change RMSE | Native gzip bytes | Offline HTML bytes |
| ---: | ---: | ---: | ---: | ---: |
| 0% | 0 | 34.951 | 192,962 | 252,790 |
| 10% | 288 | 31.717 | 228,570 | 288,018 |
| 25% | 720 | 27.263 | 271,724 | 339,383 |
| 50% | 1,436 | 19.744 | 333,113 | 423,140 |
| 100% | 2,730 | 0.000 | 431,574 | 564,913 |

Every pixel outside the rectangle matched the compact fit across all poses. Even at 100%, the recovery applies only to the 32 decoded samples at working resolution. At 25% the repair saved 3,398 native bytes over restoring the whole worst tile but had slightly higher change error inside the landmark. The controls compare downloaded HTML bytes with the editor reading, reopen both documents offline, compare browser RGBA digests against Python, and verify 160 seeks in the native Phasepaint Player. Damage controls exercise repeated indexes, malformed packets and missing or excess samples.
