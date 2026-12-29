# Loop desk

Turn a recurring shot into an editable, offline HTML file. The editor keeps lossless RGB samples and the fitted alternatives for each region. Changing a clock, painting a hold or switching a fit reuses the saved packets. Reopening a revision needs only a browser with DecompressionStream and BigInt. Open trusted files only, since the HTML includes executable code.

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

Native export uses the existing 1720 × 720 black plate, centred source grid and 12 Hz clock. It reports signed speed error as a percentage, positive for faster playback. The closest feasible whole number of repeats fits into 384 ticks. Holds can be uneven. The optional player check compares one native seek for each source pose against the edited grid including padding. **Shift** uses the original plate with retimed LIFT paths. Palette fits reuse their banks with retimed steps. Held regions, footage and directional synthesis use exact histories of the edited pixels. Large regions or many independent clocks can exhaust the native palette, track, path or decoded size budgets. Use the HTML player or FFV1 in that case, or reimport with smaller tiles for a palette overflow.

## Reading the comparison

The table measures channel RMSE and successive RGB difference RMSE including wrap, before timing and hold edits. The adjacent edited scores include those changes against the original timing. An intentional reversal can score poorly. Seam MAE is the mean absolute last-to-first change. Drift compares first and second half means. A proposed period must match overlapping samples and explain at least 95% of temporal variance after folding. The search covers integer lags up to half the excerpt. Slow trends, partial periods and multiple rhythms can defeat it.

The [adaptive methods](README.md#choose-a-representation-per-region) supply still, exact, cycle, rank and shift candidates where applicable. **Bands** separates two directional Fourier wedges according to the larger absolute spatial frequency axis. Each wedge uses independent circular correlation to find its phase ramp relative to frame zero. The reconstructed sum is rounded, clipped and stored as RGB. This can move texture inside a painted boundary. It cannot reveal hidden paint. **Footage** stores the complete resampled RGB sequence for that tile. Neither retains the input codec stream.

Payload bytes count the actual base64 text of DEFLATE packets, including dense palette indexes or translation paths. There is no separate residual layer. Hold index lists are counted separately. The download reports the complete standalone size, including metadata, all masks and reader code. Native reports actual gzip bytes. Defaults minimize RGB MSE plus ¼ change MSE plus `--penalty` times payload bytes per pixel. This predicts regional choices for the browser. Shared native costs differ.

Use 16–96 frames in steps of 16, 8–128 pixel square tiles, up to 4096 regions, 4 million pixel samples, 1720 × 720 maximum and at least one millisecond per pose. Defaults are 32 frames, 32-pixel tiles, four curves and penalty 1. FFmpeg samples the first video stream without autorotation. The reported errors exclude resizing or cadence losses upstream. Clock times are sample positions, independent of original variable frame timestamps.

## Reproduce the checks

With the same Python environment, Node 24, Playwright and Chromium available, run

```sh
CHROME="$(command -v chromium)" python3 experiments/signals/check_reel.py --player "$player"
python3 experiments/signals/check_adaptive.py --player "$player"
```

The [synthetic control](check_reel.py) imports after two lead-in frames. [Chromium](check_reel.cjs) reverses and offsets a translation, paints a hold, selects footage, directional bands and rank fits, undoes an edit and downloads both documents offline. All 32 browser poses matched the reopened files, the Python assembly and decoded FFV1. Native seeks matched the same assembly. One run produced a 212,223-byte revision, 23,550-byte standalone player, 328,764-byte FFV1 and 15,152-byte QFP2. The 256 × 112 test card above yielded a 133,838-byte native pack. Sizes depend on tooling and the embedded editor revision.

The original adjacent-frame heuristic called a steady fade a one-frame repeat. The folded variance test now rejects it and random noise while recognizing a 16-frame wave. Other controls cover cuts, a painted diagonal on a clipped tile, short input, invalid edits, existing output, distant timestamps and an injected pixel error. These are synthetic checks. Natural footage, artist preference, audio sync and real display cadence remain unmeasured.
