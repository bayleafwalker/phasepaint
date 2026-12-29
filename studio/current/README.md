# River hours

Create a self-contained, seekable edition from one [locked-off shot](../../experiments/signals/FALLS.md). Blood drives each current independently on the desktop and in WebAssembly. Both players use the same local painting. The published file needs no video decoder or inference service. Keep the source, compiler report and marks separately for editing.

## Make an edition

Set `source` to an approved local clip with at least 152 samples at 12 Hz. Use the Python and FFmpeg dependencies in the compiler guide, Node 24 and Nix. Run from the repository root.

```sh
out=$(mktemp -d)
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
OPENBLAS_NUM_THREADS=1 python3 experiments/signals/falls.py "$source" "$out/plain" \
  --player "$PLAYER" --width 320 --hz 12 --streams 5 --frames 49 --braid-samples 152
python3 blood-native/transport/lfd.py best "$out/plain/demo.qfp.gz" "$out/demo.qfp.gz"
node studio/current/edition.mjs "$out/demo.qfp.gz" "$out/river.html"
node studio/current/check.mjs "$out/demo.qfp.gz"
PP_PACK_DIR="$out" "$PLAYER" --flow demo 71 60 120
```

Open river.html directly. Choose **2 min day** and **Compare clocks**, then drag the divider. The left side plays the same compiled painting at its original timing and light. Jump ahead 45 days, pause and change the seed to see the same currents meet differently. Save a JSON state and reopen it in an edition of the same program. Identity is computed after [transport expansion](../../blood-native/transport/). The state contains no footage.

## Follow one current

Pause on a crest, choose **Hold** under its meter, then play or jump ahead. The held current keeps the displayed pose even across seed and variation changes. Hold any number of streams. **Solo** advances one stream on the live clock while all others keep their visible poses. Switching Solo captures the stream you just left. Press the active Solo again to recover earlier holds, or **Release all** to return every stream to the current time. Release can jump. Lighting continues across the painting. The left side of **Compare clocks** always shows the original unheld schedule.

A plain view still saves as version 1. Version 2 adds an array of holds in clock order (null for live or an integer numerator), a zero-based solo index or null, and a frozen numerator vector during solo. Denominators come from the verified program. Each numerator must fall in [0, period). Invalid files and links leave the displayed pose intact. Updated editions open both versions. Older editions require a plain version 1 view.

[The Blood selector](solo.blood) computes each numerator before passing the ratios to the Blood renderer. For an independent check, use captured light, hide comparison, pause and read the fractions in meter order. Pass each numerator followed by its denominator to `PP_PACK_DIR="$out" "$PLAYER" --draw-phases demo N D ...`. This yields raw RGBA8 pixels without the display scaling. The test above checks this path after holds, solo switches, seeks and release. The native interactive player still follows its regular live schedule.

## Timing and light

For ambient paintings without events, the first five seconds keep the original timing. Each clock then moves smoothly between seeded advances of 0–1,500 ms every 17 seconds. At full variation the speed ranges from about 0.868× to 1.132× before rounding. Variation zero preserves the original schedule. Seeking directly evaluates the two surrounding knots. No random state is accumulated. Daylight starts at noon and cycles through eight grades in 1,024 steps. It changes palette values in sRGB and preserves the geometry. Captured light keeps all original colours.

The [native command](../../blood-native/README.md) sleeps until the earliest clock or lighting deadline. The browser skips unchanged phase vectors. Rebuild the driver with `sh studio/current/build.sh` after changing [flow.blood](../../blood-native/life/flow.blood) or [solo.blood](solo.blood). Rebuild the reader separately with `sh experiments/living/lifeblood/build.sh`. The browser check needs Playwright, Chromium in CHROME and a native PLAYER.

## What the extra bytes buy

One local 320 × 180 waterfall at 12 Hz, five currents, balanced profile. Omit `--braid-samples 152` above for the smaller edition. Sizes include gzip for both program columns. The offline HTML also includes both Wasm modules and the controls.

| Passages per current | Local period | LFB1 bytes | LFD1 bytes | HTML bytes |
| --- | --- | ---: | ---: | ---: |
| One | 3.92–4.25 s | 684,141 | 344,972 | 497,734 |
| Three | 11.50–12.33 s | 1,790,884 | 941,236 | 1,292,754 |

The first 47 aligned frames matched across editions. In 320 native frames, all 1,355 comparisons at the old period repeated the same measured crest in the smaller edition. None repeated exactly in the longer edition. Both observations use original timing. The driver changes combinations and lighting over time. Individual details remain finite and a viewer can recognise them. See the [compiler measurements](../../experiments/signals/FALLS.md) for joins and colour error.

## Serve a painting and share a moment

For the version used in the Kotona study, add `--balance-edges --transport small --save-maps` to the waterfall compiler command and use its pack directly. Read [how to edit ownership and protect pixels](../../experiments/signals/FALLS.md#correct-the-current-map) before revising the source.

```sh
node studio/current/web.mjs "$out/plain/demo.qfp.gz" "$out/web"
```

Serve the directory over HTTPS or loopback. Keep the licence and add credits for the input art before publishing. The HTML, CSS and module can be revalidated normally. Cache the three digest-named binaries as immutable. Serve the .lfd or .lfb as unchanged binary data with no gzip Content-Encoding header. The reader verifies each file before explicitly expanding the pack. The two Wasm modules are shared across revisions with the same renderer. No server rendering or state store is required.

**Copy view link** pauses playback and stores the view in the URL fragment. Opening the link restores the same view paused. JSON saves also work in the offline edition. A view is tied to the expanded program digest, so changing only the transport leaves views valid. Replacing the art requires keeping the previous edition URL available for old links. The link does not include the picture, and playback equivalence depends on retaining the driver semantics too.

The corrected three-passage pack is 888,263 bytes. The two Wasm files add 15,384 bytes before HTTP compression. Read the [delivery measurements](../../blood-native/transport/SERVING.md) and [fixed video comparison](../../experiments/river-cost/) for the earlier cut. The practical fixed video was smaller. Choose independent clocks when the viewer or host will actually vary them.

## Compare two revisions at the same instant

Supply an earlier pack as the final argument when building an offline edition.
This includes both packs in the HTML. Use two exports of the same source with
matching dimensions, sampling rate and clock slots. The builder checks their
numeric schedules. The artist must check that the slots still mean the same
thing in each revision.

```sh
node studio/current/edition.mjs "$new" "$out/comparison.html" "$old"
PP_COMPARE_HTML="$out/comparison.html" node studio/serve.mjs 8765
```

Open the file offline or choose **Compare editions** from the editor footer.
The earlier revision is on the left. Both use the same holds, variation, light
and phase ratios, including after a long seek. **Mark changes** highlights
every changed output pixel in gold over the current version. The count excludes
the divider. Highlighting stays local to the preview. Saved views bind to
both expanded programs in order.

Run `node studio/current/compare-check.mjs "$new" "$old" "$incompatible"`
with CHROME set. The test uses two Islands revisions with changes in its
selected frame, and the five-clock Sunlight pack as a negative control.

### Follow an edge through an edit

In an edition with an earlier pack, click the painting to pause on a pixel.
The two detail windows show the same 25 × 17 crop before and after the
edit. The outline marks the adjacent pixels being compared. **Turn edge**
switches between horizontal and vertical neighbours. Play to watch the
same contact at every displayed pose. Save view retains the contact and
axis. Views from another pair of programs are rejected.

**Largest increase** and **Largest decrease** stop at the current frame
and examine all horizontal and vertical pairs. Contrast is the root mean
square of the three channel differences in displayed RGB. The selector
compares that value between the two editions, independently of the split
and gold overlay. It cannot say which edition better matches the source.
Use the [contact audit](../../experiments/signals/falls_contact.md) to
compare against the captured reference over time.

```sh
node studio/current/edition.mjs "$runs/islands-collar/demo.qfp.gz" collar.html "$runs/islands-drift/demo.qfp.gz"
node studio/current/edition.mjs "$runs/islands-patch/demo.qfp.gz" patch.html "$runs/islands-drift/demo.qfp.gz"
PP_COLLAR_HTML="$PWD/collar.html" PP_PATCH_HTML="$PWD/patch.html" node studio/serve.mjs
```

Open `/collar/` or `/patch/` locally. These comparisons preserve
the same driver schedule. Bridge has a different clock count.
