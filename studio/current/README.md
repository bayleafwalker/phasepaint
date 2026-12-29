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

## Direct the water

Build a standalone editor from a named, braided Falls directory. Use
the directory containing the matching compiler report and pack. The
builder checks their association, validates the Blood program and
embeds the current names and passage cuts. No source footage is needed.

```sh
node studio/current/direct.mjs "$work/union" "$work/water-director.html"
node studio/current/direct.mjs "$work/retake" "$work/water-replacement.html"
```

Open the first page offline. For the [shadowed bank](../../experiments/signals/falls_bank.md)
choose seed 71, variation 100 and **2 min day**. Enter sample 1375,
choose **Seek**, then locate X 151 and Y 138. **Turn edge** selects
the contact below. The crops compare the untouched and edited
versions with identical phase and lighting. Seek keeps existing holds.
Use **Release all** to resume the live timing on every current.

**Paint pose** selects an ink from the owning stream for one pixel.
**Reveal ground** clears the current at that location and pose.
**Swap with next** exchanges this pose with its cyclic successor,
including across a passage or loop boundary. The pose buttons hold
the selected stream, leaving other streams free to play. The controls
label poses from one. The phase meters and sample field start at zero.

Each change rebuilds the edited span tables and validates them in
Blood before replacing the preview. The list records which gestures
still own a change at any pose and whether it is visible under the
current light. A repeated assignment to the same ink gives no new
credit. Returning to the original ink cancels the previous change.
The last effective assignment owns a surviving pose. A swap can own
two. **Visit** holds the recorded pose. **Undo** and **Redo** include
loading another draft and moving or removing an edit.

**Save edits** keeps up to 128 gestures as JSON. **Save view** keeps
playback settings separately. **Export painting** downloads the
result as a normal gzip-compressed LFB1 pack playable without the
editor. Keep the edit file and compiler directory for further work.
Playback and the exported pack do not contain the editing history.

### Replace a passage

Recompile the shot, build a second page and use **Open edits** there.
Both editions need the same dimensions. When the source changes the
director shows the old and proposed brush positions before applying
any strokes. Compare the banks in the two patches. Use **Next uncertain**
to visit questionable matches, nudge by one pixel or enter X and Y,
then choose **Accept point**. **Reset** restores the proposed point.
**Apply edits** installs the whole draft as one undoable change.
For a fixed camera, **Keep all original coordinates** bypasses tracking.
Cancel leaves the working painting alone.

**Save edits** stores a 17 × 17 patch of mean brightness and temporal
deviation around each anchor in the JSON file. Treat this as a small
excerpt of the source. It stays local. Neither patches nor editor code
travel in the exported painting. A hand correction travels as an offset
from the tracked anchor, even after another save and replacement.
Older drafts lack patches and need manual review on a new source.

At the selected location the director checks the current's name, selects the
same passage number and maps the centre of its old pose interval
into the new passage. The closest available sRGB ink replaces a
missing colour. Review carried, remapped and recoloured entries,
especially where shortening a passage makes edits coincide. If
the owner changes, the passage disappears, or the pixel no longer
has a single unambiguous moving owner, the gesture remains in the
draft. Select a replacement point and pose and choose **Move here**,
or remove it. Unresolved gestures block export.

The matcher samples twelve evenly spaced phases of each unedited
painting, searches up to 20 pixels per axis and refines twenty candidates.
Lower patch error and a larger margin over the runner-up favour a
distinct match. Weak texture, poor comparisons, ties and search limits
require review. A shared shift among at least 80% of three or more
distinct confident anchors within 48 pixels can suggest a better point.
The warning stays until the artist checks it. Scores describe the patch
match before neighbour suggestions and hand adjustments.

This handles small translations. Zoom, parallax, cropping and changing
shapes can still fool it. A reused name or reordered passage can change
artistic meaning. The director supports non-overlapping
current masks over a static ground, one pose per local sample and
unit-step clocks with zero offset. It edits individual points only.
The [gesture inspector](../reveal/) handles layered mask artwork.

### Verification with a recut

For the local River Hours check, build the Union control in the
[joint fit workflow](../../experiments/signals/falls_join.md).
Build a second edition with the same source, anchors and options
through the crest fit, changing `--frames 49` to `--frames 46` and
omitting `--join-guard`. Save this second directory as `$work/retake`.

```sh
node --test studio/current/{direction,camera}.test.mjs
node studio/current/direct-check.mjs "$work/union" "$work/retake"
```

The third passage of Main sheet changed from samples [7,46) to
[7,53). The edit at (151,139) moved from zero-based pose 132 to 131.
The offline Chromium check compared exported pixels with the native
Blood renderer before and after transfer, then repaired a conflicting
binding. It also checked overlap, history and rejection of an
incompatible draft at a 390-pixel viewport width. The model tests
compare 128 overlapping updates with a dense oracle across every
pose of a two-row fixture. These checks cover one recorded source
and synthetic replacements. Mobile energy and dropped samples on
physical displays still require device measurements.


On a grid of 118 editable River Hours positions an artificial pan
(+7, −4) recovered all 118 locations. On the fixed-camera recut, local
matches alone kept 79 correct positions. Nearby anchors brought that
to 117. The matcher flagged 74 proposals including the one remaining
error. These counts use known camera displacement as the reference,
before any current or passage checks. They say nothing about where a
particular water particle should go. The browser test also checks a
one-pixel correction carried back through the reverse pan.
