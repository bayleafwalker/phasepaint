# Independent currents from one shot

Use [falls.py](falls.py) with a short, locked-off shot of streams, spray or several areas of independently moving texture. It produces an ordinary [LFB1](../../blood-native/life/README.md#program-contract) painting for native Blood and the browser Blood interpreter. Playback needs only the gzip painting. The JSON beside it records what the compiler chose and measured. Keep both local when the source has restricted rights.

## Build and play

From the repository root, use Python 3 with NumPy and SciPy, plus FFmpeg and ffprobe. The example uses just over nine seconds of a shot. Assign `source` to an approved local video and choose a fresh output directory.

```sh
export OPENBLAS_NUM_THREADS=1
player="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
dest="$(mktemp -d)/currents"
python3 experiments/signals/falls.py "$source" "$dest" --player "$player" \
    --width 320 --hz 12 --frames 49 --streams 5 --search 62
PP_PACK_DIR="$dest" "$player" demo
```

The example scans 114 samples. It writes `demo.qfp.gz` and `report.json` after the selected profile and both alternatives pass Blood checks. For a shorter scan, reduce `--search` to the number of candidate starts. Set `--start` in milliseconds to skip a cut. The default uses 3 streams and 32 poses. For a single correlated subject use `--streams 1`. Increasing streams splits motion spatially, reduces colours per stream and creates more interfaces. Use the smallest count that preserves the relationships in the shot. Use [Loop desk](REEL.md) for precise local retiming, held pixels, or a shot whose direction needs to stay coordinated.

Pass `--marks file.json` for named review rectangles in working pixels. [waterfall.json](waterfall.json) fits the existing 320 × 180 waterfall control. Marks affect reporting only. `--selected faithful` keeps more low-level movement and `--selected spare` favours longer flat runs. All three profiles are measured. The default is balanced. `--raw-cuts` disables the cross-stream contrast correction.

## What evolves

The ordered clocks own disjoint winding regions from left to right. At sample `t` each clock reads pose `t % period`. Use the integer periods in the report to drive a different clock vector through `--draw-phases` or `drawPhases`. Slow one stream, seek to any combination or freeze a detail without changing the others. The static plate always stays registered. Independent combinations preserve the painted currents, with no tracking model, control file or video decoder on the playback path. The source remains necessary to change the segmentation or refit the palette.

For five streams at 12 Hz the local motifs last 3.92 to 4.25 seconds. The 47, 48, 49, 50 and 51 sample clocks realign at 46,981,200 samples, or about 45 days. A viewer can see a local motif repeat much sooner. The compiler measures similarity over the first hour of possible lags, beginning at half the shortest motif and ending before exact clock realignment if it comes sooner. Cyclic autocorrelation gives the exact **mean squared RGB distance over all starting times** at each lag, averaged over pixels that receive a dynamic ink. The period of each local term suffices because the painted regions never overlap. The five-stream balanced result reached its closest measured lag at 39,984 samples (55 min 32 s), RMS 22.475 versus 34.115 at one tick. This is a signal comparison. It gives no guarantee of perceptual novelty.

## How the compiler chooses its motion

1. FFmpeg area-resamples the first video stream into silent 8-bit RGB. The input must fit the authored crop, the 32 million sample-pixel limit and the requested interval. Very quiet, mostly held or abruptly cut shots can fail the motion checks.
2. Across the scan, minimum-cost connected paths follow valleys in temporal variance. Each cut stays within a motion-energy corridor. The solver penalises sideways steps to keep boundaries compact. It assumes side-by-side flows. It cannot infer depth, reveal occluded material or follow a subject crossing a boundary.
3. All streams start together. For each candidate start, the compiler compares the first and last samples with the actual recorded successors and predecessors and penalises wrap motion far from the typical transition. It minimises that combined cost across the streams. At least one real sample is available before and after each window. No reverse playback or artificial still frame is inserted.
4. Two adjacent signals X and Y initially have difference variance `var(X) + var(Y) − 2 cov(X,Y)`. Independent clocks can remove the covariance and expose a sharp moving border. The compiler estimates this loss in mean RGB brightness. In a narrow corridor it scales the temporal residual around each pixel’s own mean, with a minimum variance factor of 0.08 and a two-pixel taper. This can trade a little motion for calmer borders. The report checks all reachable pairs of neighbouring poses, including shared clock factors. Reported edges are fixed across profiles and touch a source pixel with temporal RGB RMS above 5. The checks cover neighbouring contrast, not physical continuity.
5. The average plate and each current get separate deterministic Lloyd palettes. A row solver picks either the underlying plate or one moving ink at every eligible pixel. It minimises summed RGB mean square error plus a charge for each new ink run. Returning to the plate is free. The compiler emits ordered static spans followed by animated spans. The 64-layer reader plus its background fill allows up to 65 actual colours.
6. Each candidate runs through the native crop stream beyond the longest local wrap. The compiler checks every RGBA byte against independent array assembly. It also checks direct phase queries just before joint recurrence, at recurrence, and for the vector derived from sample 10¹⁵ + 19. These phase checks bypass host timing.

## Measured waterfall results

The supplied local 1280 × 720 shot was sampled at 320 × 180 and 12 Hz. No camera media accompanies these tools. The three-stream search chose sample 31, the five-stream search chose 48. Comparisons use the aligned prefix of 31 or 47 poses, before the first local wrap. Error uses 8-bit RGB levels. Change RMSE compares adjacent frame differences. The named waterfall region measures RMS of those differences.

| Streams | Fit | Gzip bytes | RGB RMSE | Change RMSE | Falling water RMS | Camera RMS |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 3 | Faithful | 812,121 | 6.252 | 4.920 | 45.601 | 46.659 |
| 3 | Balanced | 554,235 | 6.541 | 5.509 | 45.510 | 46.659 |
| 3 | Spare | 365,679 | 7.411 | 7.191 | 44.827 | 46.659 |
| 5 | Faithful | 945,589 | 6.988 | 6.284 | 49.829 | 50.844 |
| 5 | Balanced | 684,141 | 7.215 | 6.661 | 49.418 | 50.844 |
| 5 | Spare | 467,533 | 7.910 | 7.922 | 48.921 | 50.844 |

For the three-stream balanced painting the two interfaces had source RMS contrast of 17.45 and 18.19. Uncorrected playback raised that to 28.22 and 29.64 across 992 and 1,056 reachable pairs. The guard brought it to 16.36 and 15.99. Peak contrast fell from 51.32 and 46.95 to 24.22 and 23.32. RGB error increased from 6.403 to 6.541. All three stationary landmarks stayed still.

To separate palette loss from animation loss, `paletteOnly` maps each original sample independently to the nearest actual emitted colour, using one unsigned byte per index. This ignores stream ownership and run cost. `versusIndexed` compares playback to that reconstructed indexed sequence. `indexed256` separately fits a global palette up to the 8-bit ceiling of 256 colours. The `versusIndexed256` score uses that independent reference for every candidate over the common aligned interval. Its nearest-colour assignment is exact for that palette. The palettes themselves are heuristic fits. These RMSE values do not add.

| Five streams, balanced | RGB RMSE | Change RMSE |
| --- | ---: | ---: |
| 256-colour reference vs camera | 2.548 | 2.043 |
| Emitted 65-colour reference vs camera | 5.145 | 2.873 |
| Playback vs 256-colour reference | 7.282 | 6.833 |
| Playback vs emitted reference | 6.204 | 6.793 |
| Playback vs camera | 7.215 | 6.661 |

## Reproduce

```sh
python3 experiments/signals/check_falls.py "$player"
# Optional, requires the existing local camera control with the matching digest.
python3 experiments/signals/check_falls.py "$player" --source "$source"
```

The synthetic checks enumerate every row labelling of a small example, compare the recurrence and boundary calculations to complete frames of a shared-factor schedule, force a wrong native oracle pixel, and exercise bad intervals, flat footage, cuts, overlapping ownership, oversized palettes and existing outputs. The camera check repeats both stream counts with compensation on and off, verifies all three fits with Blood, and compares the same crossings. Results describe one locked camera. Pixel energy can reward noise and cannot establish whether a viewer prefers the painting.

## Extend each current with more of the original shot

The five clocks above defer joint realignment, but each crest still repeats every four seconds or so. Braid keeps the opening and adds two disjoint **captured passages** to every current. It needs enough footage on both sides of the primary passage to select them. With the local control, use all 152 available samples at 12 Hz.

```sh
braid="$(mktemp -d)/braid"
python3 experiments/signals/falls.py "$source" "$braid" --player "$player" \
    --frames 49 --streams 5 --braid-samples 152 --marks experiments/signals/waterfall.json
PP_PACK_DIR="$braid" "$player" demo
```

The sample count includes the initial scan. The compiler reserves one genuine predecessor and successor at the ends. For each current it searches both orders of the additional passages. Each spans at least three quarters of its primary duration rounded down. The cost combines how well the new neighbours match the recorded handles, the deviation from typical motion, a penalty for the worst join, and a small preference for longer routes. A source pose can occur only once per current. The solver excludes already assigned lengths and stays within the 384-pose reader limit. It records half-open source intervals in `passages`, with sample zero at `startMs`. The output is an ordinary five-clock LFB1 program.

In the waterfall control the search preferred chronological neighbours wherever possible. This left just one discontinuous transition per current. Forcing the earlier passage to play immediately after the opening in all five streams gave 15 discontinuities and a 1,768,547-byte pack. The selected schedule keeps five discontinuities for 1,790,884 bytes. These are finite captured paths. A single current eventually repeats.

| Measurement | Grove | Braid |
| --- | ---: | ---: |
| Sample periods | 47, 48, 49, 50, 51 | 144, 148, 138, 139, 142 |
| Duration of one current | 3.92–4.25 s | 11.50–12.33 s |
| Gzip bytes | 684,141 | 1,790,884 |
| Exact returns at original local periods, 320 native frames | 1,355 / 1,355 | 0 / 1,355 |
| Softened luma difference at exactly 4 s | 20.603 | 26.958 |
| Softened luma difference across lags 47–51 | 19.262–24.048 | 26.958–27.165 |

The camera check captures 320 consecutive RGBA frames from each native pack. For each current it compares all pairs separated by that current’s original period over source pixels with temporal RGB RMS above 5. For the luma comparison, it weights RGB by 0.2126, 0.7152 and 0.0722 and applies a spatial Gaussian with σ 1.15 pixels. It measures RMS differences across the entire moving mask at fixed delays. This reduces the influence of single-pixel noise. The change is evidence of weaker short repeats. Viewer perception remains unmeasured.

The first 47 native crops match byte for byte. Main fidelity metrics still compare that shared prefix. Each `seams[].pathFidelity` compares the complete local route against the corresponding camera samples on its motion mask. The three central streams retained 38.37, 46.61 and 35.49 RMS motion against 39.23, 48.40 and 36.22 in their camera paths. The actual splice RMS values were within 10% of ordinary transition RMS on all five streams. The larger set of reachable poses also introduced stronger rare boundary contrasts. The highest peak rose from 39.70 to 42.29. The local `crest` records compare each isolated current over its own complete cycle. The native comparison above includes neighbouring streams and a fixed time interval.

## Balance rare boundaries under independent clocks

[River Hours](../../studio/current/) can speed up different currents at different times. A border that looks fine under a shared timeline can show a bright line when two rare poses meet. Use `--balance-edges` for a second pass after the inks and runs have been fitted. This option can change individual pixels even in the aligned opening. Existing workflows keep their original pixels by default.

```sh
rill="$(mktemp -d)/rill"
python3 experiments/signals/falls.py "$source" "$rill" --player "$player" \
    --frames 49 --streams 5 --braid-samples 152 --balance-edges --transport small \
    --marks experiments/signals/waterfall.json
PP_PACK_DIR="$rill" "$player" demo
```

With `--transport lfd1`, the compiler calls the [span transport](../../blood-native/transport/) to pack each candidate. With `small` it tries several gzip strategies and keeps the original LFB1 if smaller. `trim` also drops [hidden paint](../../blood-native/transport/TRIM.md), which saves about 3% on a waterfall. The default `lfb1` preserves compatibility. For transport runs the report distinguishes `lfbBytes` from the delivered `bytes` and records the actual `encoding`. The native verification uses the selected delivery bytes.

### Controls and limits

The evaluator fixes a set of neighbouring pixel pairs per border using the source motion mask. It computes the RMS difference of the RGB values across those pairs in each aligned camera frame. The highest of those frame scores is the target for that border. For the fitted painting it evaluates **every combination of poses** on the two clocks by matrix multiplication. The shared timeline is a subset whenever two periods share a factor.

The repair considers one local ink replacement at a time, including revealing the underlying plate. For a proposed change the solver checks every opposite pose, sums contributions from corners that touch multiple neighbours and penalises departures from the fitted colour. A step must reduce the sum of excess squared contrast and cannot raise the affected row or column maximum. Previously static pixels and junctions belonging to multiple borders stay fixed. Greedy search can stop with violations, including when a repair would need multiple simultaneous changes. Each interface is limited to 1,024 attempts or four times the sum of the two pose counts, whichever is smaller.

Inspect `trials.balanced.interfaces` in the report. The regular-clock maximum is `peak`. The independent maximum is `allPeak`. For a direct check, pass the two indices in `allPeakPoses` over the corresponding periods to Blood as phase ratios. Supply zero for the other clocks. A positive `aboveSourcePeak` counts remaining combinations over the target. Scores describe the measured border as a whole in the original palette. They cannot rule out every individual pixel defect or predict contrast after a lighting change.

### Results on the same captured paths

Rill uses the same source, timing, masks and palette choices as balanced Braid. All figures below are at the original 320 × 180 working resolution. The reference covers the first 47 aligned camera frames. Each peak is RMS across the fixed border at its own highest-contrast pose pair.

| Border | Independent combinations | Camera peak | Braid peak | Rill peak | Combinations over target before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1–2 | 21,312 | 30.748 | 42.293 | 30.747 | 317 → 0 |
| 2–3 | 20,424 | 27.348 | 33.224 | 27.348 | 193 → 0 |
| 3–4 | 19,182 | 26.275 | 29.509 | 26.272 | 66 → 0 |
| 4–5 | 19,738 | 27.755 | 37.463 | 27.745 | 312 → 0 |

The 260 corrected pixel poses cost 151 bytes in the smallest delivery. Aligned RGB RMSE against the camera changed from 7.215 to 7.219. Change RMSE moved from 6.661 to 6.668. Against the 256-colour indexed control the corresponding Rill errors were 7.285 and 6.840. Falling-water motion stayed at 49.418 RMS against 50.844 from the camera. Softened four-second luma difference was 26.954 against Braid’s 26.958. No exact returns appeared in the 1,355 old-period comparisons. The nearest measured hourly lag stayed at 20,424 ticks.

| Fit | LFB1 gzip | LFD1 gzip level 6 | Smallest gzip |
| --- | ---: | ---: | ---: |
| Braid | 1,790,884 | 941,236 | 888,112 |
| Rill | 1,791,010 | 941,339 | 888,263 |

The camera control in `check_falls.py --source` checks the four independent maxima via native phase queries and compares the full unedited area across 148 native poses. Synthetic controls include an edge with zero contrast at every shared-clock sample and maximum contrast under independent phases. A deliberately frozen border remains over target and must be reported.

## Correct the current map

For a local timing change after fitting, [open Current brush](CURRENT-BRUSH.md). It works offline from the saved painting and maps. It can hold or shift one crest without changing neighbouring pixels.

Install Pillow for the map workflow and synthetic checks. Add `--save-maps` to the compile command. The new directory includes an RGB ownership image, a black hold mask and a binding to the sampled source. The maps are authoring inputs and add no bytes to the delivered program.

Copy the three files to a working directory. Paint `owners.png` with its existing colours, using a one-pixel pencil with smoothing off. Each colour names one independent current. Paint white on `hold.png` wherever the quantised static plate should remain visible through every pose. Keep other pixels black. A hold fixes motion, so a later daylight grade still reaches that pixel.

```sh
edited="$(mktemp -d)"
cp "$braid"/{binding.json,owners.png,hold.png} "$edited/"
# Edit the copies and compile to a fresh directory.
python3 experiments/signals/falls.py "$source" "$edited/result" --player "$player" \
  --streams 5 --frames 49 --braid-samples 152 --balance-edges --transport small --maps "$edited"
```

Recompile with the same scan length, dimensions, clock rate and shot. A different shot, partial transparency, foreign swatches or a highly fragmented boundary fails before export. The source binding checks sampled RGB. Moving an edge can change the best starting pose, colours and timing for other currents because the compiler refits the shot. Compare report.json and keep the last good revision. The map is a proposal for where to look for motion. Variance and the fitting profile still decide which pixels move.

The River hours edition rebuilt byte for byte with map export enabled. Its ownership image took 1,037 bytes, the blank hold mask 135 and the binding 205. In the synthetic check an edited boundary moved one pixel to a neighbouring stream and a hold kept eight formerly active cells fixed for 64 native frames. Reopening unchanged maps preserved the pack. Mismatched sampling, nonbinary holds and an unknown colour failed.

## Check joins under changing light

Use [the full daylight sweep](../../assurance/river/) to compare every neighbouring pose pair under each Blood grade. With `--balance-edges`, pass `--margins` followed by one integer from 0 to 25 per boundary to reserve a percentage of the measured contrast. The order follows the numbered currents. A fitted margin can help bright foam next to a darker stream at night. Keep the aligned colour error beside the grade report. Use `--only-selected` when revising an already chosen profile. It skips compiling the two alternatives and still checks native replay.

## Paint enclosed regions and disconnected currents

Use `--anchors` when left-to-right cuts miss the shape of the motion. Mark a few points or strokes in each subject. The compiler grows each mark across the working grid, following nearby pixels with similar colour histories. An enclosed patch can turn independently of the surrounding water. Two detached ripples can share one clock. A current owns a fixed area throughout the shot. Use this for motion inside a silhouette. A foreground subject that travels outside it still needs tracking and a backing layer.

With the original waterfall control, run from the repository root with Pillow installed.

```sh
out="$(mktemp -d)/islands"
python3 experiments/signals/falls.py "$source" "$out" --player "$player" \
    --streams 4 --frames 49 --braid-samples 152 --only-selected \
    --anchors experiments/signals/waterfall-anchors.json \
    --marks experiments/signals/waterfall.json --balance-edges --transport small
node studio/current/edition.mjs "$out/demo.qfp.gz" "$out/river.html"
node experiments/signals/current-desk.mjs "$out" "$out/brush.html"
```

Open River hours and solo current 4 to watch the narrow central fall. Solo current 2 to see both outer streams together. In Current brush, **Show currents** exposes the ownership map and lets you restrict a timing stroke to one region.

Use the [four-current description](waterfall-anchors.json) as a template. Set the working width and height and supply one entry in `regions` per clock. Record order is clock order. Give each a unique name and one or more strokes. A stroke is a list of zero-based integer `[x,y]` points. A single point is a pin. Successive points are joined with a one-pixel pencil. Different currents cannot share a pin.

The compiler saves a sparse `anchors.png` and the normal maps. Paint that PNG with a hard pencil and pass the revised file to `--anchors` to grow again. Leave unused pixels black. Use opaque RGB with the current swatches in order, `#31abd1`, `#feb846`, `#9d5ac6`, `#64ce7e` and `#f46266`. PNG input receives numbered names. Anchors are reusable at matching dimensions. Check that they still point to the intended subjects after changing the footage. For exact boundaries, edit the completed `owners.png` and use the source-bound `--maps` workflow instead.

### What gets measured

Each horizontal and vertical neighbour incurs a path cost of 16 plus the rounded RMS difference in the two RGB histories over the scan. A shortest-path search runs from each current’s pins. The lowest total cost wins, with earlier clock order breaking ties. Every pin must survive. Growth is deterministic and uses no model. Full ownership can also be reopened where no viable vertical subdivision exists. Highly fragmented maps fail before palette fitting. Each current still needs enough real motion for the chosen profile.

On the same 320 × 180 waterfall, six strokes pinned 576 pixels. The 113-sample scan produced the following regions. The animation uses 152 captured samples at 12 Hz to select three passages per current.

| Current | Working pixels | Pixels that changed when scrubbed | Poses |
| --- | ---: | ---: | ---: |
| Stone lip | 31,158 | 2,207 | 132 |
| Outer trickles | 16,256 | 3,939 and 1,350 | 143 |
| Main sheet | 9,008 | 8,651 | 139 |
| Silver thread | 1,178 | 1,178 | 138 |

The LFD1 pack took 900,893 bytes, compared with 1,909,258 bytes for its LFB1 gzip. There were 148 ordinary native checks. An additional 552 native phase queries swept each clock while the others stayed at zero. Every exterior pixel held. Every interior pixel matched its corresponding pose in simultaneous playback. On the aligned first 47 samples, camera RGB RMSE was 7.179 and change RMSE was 6.940. Inside the enclosed current the corresponding errors rose to 13.606 and 18.125. Motion RMS there was 50.683 against 55.736 in the camera samples. None of the 76,283 neighbouring pose pairs exceeded its measured aggregate border target under the original palette. The [daylight audit](../../assurance/river/) found 17,649 excesses under other grades. Rebuild with `--margins 2 10 0` for the corrected 900,854-byte edition. All 78,113,792 measured pairs and grades then stayed within the aggregate reference.

Run `python3 experiments/signals/check_anchors.py "$player"` for the one-column motion control, saved-map and PNG replay, a deliberately wrong ownership oracle and damaged-input tests. Append `--source "$source" --existing "$out"` to check the native camera sweeps against a saved build. Omit `--existing` for a fresh temporary build. The River hours timing suite also passed on this pack in offline Chromium, including mobile save and reopen, hold, solo and native parity.

Use the optional [individual edge repair](falls_edges.md) to reduce
single-pixel peaks that a whole-interface average can hide. Inspect
the output at equal phases with [Compare editions](../../studio/current/#compare-two-revisions-at-the-same-instant).

## Connected structures

[Share a motion path and fit its contacts](falls_share.md) when a painted boundary cuts through a continuous structure.
