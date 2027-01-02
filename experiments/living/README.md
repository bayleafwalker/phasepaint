# Phasepaint Studio · Direct a living painting

[Open Glasswater](./?scene=glasswater) · [Open Last Ferry](./?scene=last-ferry) · [Editable paintings](paintings.living) · [Native Blood compiler](../../blood-native/life/) · [Offline delivery](../applications/collection/)

From the repository root run `node studio/serve.mjs` and open
[the local editor](http://127.0.0.1:8765/). Choose **Last Ferry**, drag
**crossing** to one quarter and pin it. Press **Play**. The boat holds its
turn as the water and wind continue. Release the pin and it resumes there.
**Reset to timeline** restores all three clock relationships.

Click the painting to follow a pixel through the layers under it. Use the
arrow keys for a one-pixel step and click a contributor to edit it. A bookmark
keeps the sample, selected layer, clock, exact phases and pins at that rate.
It lives in this browser. A take saves the visible phase changes with elapsed
milliseconds. Replay holds each recorded sample until the next. Save the
painting too, since opening a take requires the matching scene digest and
clock order. Recording stops at one hour or the frame budget, at most
36,000 frames. Directed playback, recording and replay leave the timed
event journal alone.

For [Glasswater](crossing/), select 12 Hz and seek to sample 27. Trace
(80, 43) to see the egret obscure the lantern. Trace (80, 71) for the
reflected overlap. Pin **boat**, then move **flight** to reveal the wick.

### Reuse a performance

Use **Open take** for exact playback of the same revision. For a different
revision or painting, expand **Adapt a performance**. Load a take or
TreeTuber recording, or choose **Use last take**. Clocks with matching names
start linked. Assign other signals explicitly, leaving **Timeline** on any
clock that should keep moving on its own. During a hold, free clocks are sampled at 60 Hz. Create the replacement take and
save it separately. The original file stays untouched. **Previous take** swaps between the last two takes in this tab.

TreeTuber time is rounded to milliseconds. The last sample at each
millisecond wins. Signed signals span the turn from −1 to +1, wind wraps
once per unit, and held intensities select the final pose at full strength.
Signal conversion uses 65,536 positions. Existing phase pairs retain their
exact ratios. No audio, camera frames or viewer names enter the take.

### Check the delivered painting with native Blood

Save the JSON take, and use the matching bundle or the edition's source
JSON with its actual pack. From the repository root, run

```sh
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
node experiments/living/replay.mjs edition/source/last-ferry.json \
  edition/packs/last-ferry.qfp.gz last-ferry.take.json 0 40 40
```

The optional final arguments select elapsed milliseconds and pixel x and y.
The tool rebuilds the exact LFB1 program, traces the layer stack and checks
all recorded pixels and events against native Blood streams, Wasm and the
source. It reports a digest of the concatenated RGBA frames. The check
processes each recorded sample once, with a 2 GB output work limit.
For a host that already knows clock order, **Save phase inputs** downloads
the raw vector stream for [the native reader](../../blood-native/life/).
The filename includes its frame count. Keep the JSON for timing and
revision checks. [Artist backups](../applications/collection/#keep-a-separate-artist-backup)
can preserve related files with the edition.

The built-in LFB1 reader checks both source and program digests before using
positional clock inputs. A missing or stale program falls back to the editable
renderer. North Mole has articulated joints and a moving beam. Reed Light
retains a [v1 source](legacy.json) for comparisons. The older two-scene
[collection](collection.living) remains available for existing consumers.

Rebuild the library and compare the checked-in files from this directory.

```sh
out=$(mktemp -d)
node publish-library.mjs "$out/library"
cmp paintings.living "$out/library/paintings.living"
cmp programs.json "$out/library/programs.json"
node --test direction.test.mjs
node direct-check.cjs
```

The browser check uses Playwright and Chromium. Set `CHROME` to an existing
browser executable and `PLAYER` to the native Phasepaint Player for native checks.

Choose a layer to inspect its bounds and clock. The editor supports color,
path, seed, mask coverage and articulated joint/part JSON edits, with undo and
redo. Mask coverage is canonical base64 for cropped row-major bytes of `0` or
`255`. A static `mask` can draw an exact shape, and a `pose` may move one exact
mask instead of filling its rectangle. An `articulated` layer has ordered
parented joints with integer offsets and quarter turns. Its parts carry exact
binary masks. Solo and onion skin affect preview. Pin two views and save their
composite comparison.

A scene too large to draw whole opens in a window. Zoom with the buttons or Ctrl
and the wheel, drag to move, and use Find layer to go to the selected one. Every
pixel you see is exact, but zoomed out it is one of many: the line under the
painting says how many.

### Local edit recovery

The editor keeps every edit on this browser and brings it back when you reopen
the painting. **Undo** still steps through the recovered edits. Clear **Keep
every edit on this browser** under **Layer → Local recovery** to save by hand.
Ctrl+Z undoes and Ctrl+Shift+Z or Ctrl+Y redoes. Closing a tab with unsaved work
asks first.

**Loop** and **Start at** under **Direct the clocks** set how long a clock takes
to come round and where it begins. Use 8, 1.25 or 4/3. Exports and the **Send to**
buttons for Light desk and Remix use your speeds. The browser remembers them for
each painting, and **Original speeds** puts the first ones back. Undo leaves them
alone. A `.living` bundle has no place for speeds, so **Save bundle** writes a
`.scene.json` file for a retimed painting. The editor and
`phasepaint --compile` both read it.

**Finish → Export painting** writes a `.phasepaint` file with the same program as
`phasepaint --compile 144`. The **Send to** buttons open the painting in another
Studio tool in a new tab.

Open **Layer → Local recovery → Checkpoint** to keep the current painting
edits, undo and redo in this browser. Check **Save after each edit this
session** to update that copy on edits, undo and redo while this painting is
open. Wait for **Saved edits** before closing. Reopen the original source and
choose **Recover** to restore the saved branch. **Discard copy** leaves the
open painting in memory. Use **Save bundle** to take the current scene to
another device. The bundle does not carry edit history.

Each painting has a separate history. Undo and redo share a 256 KiB budget
and a 256-step ceiling. The counter measures UTF-8 bytes of reversible
layer changes. It excludes the source, current painting, JavaScript object
overhead and external references. The oldest steps expire first. An edit
larger than the whole budget still applies and clears both stacks. A no-op
keeps redo. The checkpoint stores the net changes from the original source
as well as the retained steps, so expired edits survive recovery.

The 1 MiB checkpoint is keyed by SHA-256 of the original scene JSON,
including field order. A changed source with the same name gets a different
slot. Recovery verifies a checksum and replays both directions against
the scene validator before replacing anything. These checks detect damage
and mismatches. They do not authenticate the writer. Web Crypto and browser storage must be available. A quota error leaves open edits usable.
Auto-save compares the complete saved record inside an IndexedDB
transaction. Concurrent writes from the same starting point can only
commit once. On conflict the losing tab keeps the open edits in memory
and disables automatic saving. Save a bundle before choosing which copy to
recover. The first read can open an older localStorage checkpoint. After
a write or discard, IndexedDB takes precedence over that legacy record.
Browser settings can clear both stores.
Saved takes, bookmarks, playback position and event journals remain separate.

In [the repeatable Glasswater check](edit.test.mjs), 96 three-by-three
strokes on `gate-0` used 7,138 bytes of reversible deltas. Keeping every
prior mask took 1,966,080 ASCII characters. The checkpoint at 76 undo
and 20 redo steps occupied 13,978 bytes. This compares serialized data.
Actual heap use depends on the engine and retained views.

```sh
node --test experiments/living/edit.test.mjs
CHROME="$(command -v chromium)" node experiments/living/recovery-check.cjs
```

## Scene versions and clocks

Version 1 keeps `hz`, clock period/offset pairs, ripple recipes without a pose
count, and events at integer clock ticks. Version 2 removes `hz` and stores
clock ids only. Each v2 ripple declares 1–4,096 poses. A v2 event is a cyclic
half-open interval with exact `start` and `end` fractions `[numerator,
denominator]`. Endpoints must differ, and an interval may cross phase zero.
Validation compares fractions exactly with `BigInt`.

Version 2 timing comes from a separate driver profile. Each driver gives
a clock's rational period in seconds and rational cycle offset. The default
host profile uses 12 samples per second. `sample(scene, tick)` maps a host tick
to exact rational phases. `profileFor(scene)` exports nearest integer-tick
periods and offsets, signed relative speed errors, and the joint loop length.
The renderer accepts named phase records for v2, so clocks can be previewed
independently without changing the saved scene.

## Events and local state

V2 events stay active over their declared phase interval. Playback journals an
event when the playhead enters that interval, keyed by event id and absolute
host tick. Duplicate delivery is ignored. The lab uses one IndexedDB read/write
transaction per batch and scene, sampling rate and event definition. The first
open imports any valid version 1 localStorage record. Reset commits an empty
record so an older browser tab cannot restore the old history on append.
Concurrent tabs see the latest frontier on their next transaction. Events
older than that frontier stay suppressed. Storage errors fall back to tab
memory. The synchronous openJournal helper remains for single-writer hosts.
Run node experiments/living/journal-check.mjs with CHROME set for the
two-tab test. Seeking or scrubbing does not deliver events. Bookmarks
store a scene-local host tick and selected layer in this browser. They are
separate from scene data and the event journal.

## Bounds

- Scenes have at most 64 layers, clocks and events. A version 2 canvas is up to
  1,048,576 pixels on an edge and 4,294,967,295 in all. Version 1 stops at 4,096
  and 4,194,304. Each mask holds at most 4,194,304 pixels. Exact binary crops total at most 16 million bytes. Articulated layers
  have 1–16 joints, 1–32 parts and 1–4,096 matching poses. Validation limits
  covered-mask pose checks to 16 million pixel samples across a scene.
- Interactive preview draws a canvas whole up to 4,194,304 pixels and 64 million
  canvas pixels summed over layer poses. Beyond either, the editor shows a
  version 2 scene through a window that zooms and moves. That and the browser
  compiler also stop at 64 million, but count only the rows or mask pixels each
  pose paints, so a [large canvas](lifeblood/LARGE.md) previews and exports.
  Version 1 scenes stop at eight million. Browsers without WebAssembly use the
  window from there. A `.living` file or collection
  is at most 32 MiB. A collection holds up
  to eight distinct scenes and verifies each scene's SHA-256 digest.
- The offline native compiler accepts scenes up to 256 × 128 pixels. Static
  layers are folded in order. Overlapping animated regions retain draw order
  when their joint clock period is at most 384 ticks. Compilation is bounded
  to 64 million layer-pixel samples, 64 output tracks and 32 MiB decoded QFP.
- The phase profile's full joint loop may be longer than the lab's one-million
  host-tick inspection window. Seeking still evaluates the selected exact
  phases directly.

## Build and compare offline

With repository dependencies installed, use Node 24 and Phasepaint Player. The
browser check also requires Playwright, Chromium and its shared libraries.

```sh
export PLAYER="$(nix build ../..#blood --no-link --print-out-paths)/bin/phasepaint"
node --test --test-isolation=none *.test.mjs ../../engine/living-bridge.test.mjs
CHROME=$(command -v chromium) node check.cjs
out=$(mktemp -d)
node publish-example.mjs "$out/build"
node ../../engine/living-bridge.mjs "$out/build/collection.living" --scene north-mole --out "$out/demo.qfp.gz"
cmp "$out/build/north-mole.qfp.gz" "$out/demo.qfp.gz"
PP_PACK_DIR="$out" "$PLAYER" --seek demo 24 > "$out/frame.rgba"
```

The example builder writes editable JSON, generated coverage, review reports,
QFP packs and a collection without network access. The bridge validates the
portable scene or collection, selects a scene, exports its phase profile and
compiles the existing native QFP format. Use `--collection-dir NEW_DIRECTORY`
to compile every scene. Start the player with `PP_PACK_DIR` set to that
directory and press Left or Right to switch paintings.

For a source plate, `node assets.mjs plate.png report.json scene.json
edited.json --masks` inspects and imports an opaque PNG into a scene. It preserves
first-seen palette order, emits exact high-bit-first binary coverage and hashes,
and rejects more than 256 colors or 64 layers. `reviewReport` measures layer
bounds, coverage, pose direction, loop closure and tick-zero occlusion.
Landmarks and scalar pixel comparisons provide exact checks alongside visual
review.

The original QFP packs and v1 scenes remain compatibility fixtures. The
interactive Orchard uses WebGL. A [portable study](../directions/#the-colour-of-a-day) also runs in Blood.

## Lifeblood playback

[Run the exact packs and inspect their format](lifeblood/). The lab now
runs [Phaseblood](../../ARCHITECTURE.md) in WebAssembly on v2 scenes with 12, 60 and 144 Hz sampling options.
The display can present fewer frames. The native exporter accepts `--exact`
to keep rational periods and offsets. For an exact QFP export the 384 limit
applies to held slots in a component, allowing long single-clock periods.
The rounded example below remains available for earlier players.

For longer paths use the [Blood JSON compiler](../../blood-native/life/)
and LFB1. Ripple counts, translated paths and joint paths accept up to
4,096 poses within the separate input, coverage and work budgets. A
4,096-pose track may contain repeated holds. Sampling cadence remains
a host choice.

## Drive a painting from outside

```js
import {render} from './render.mjs'
import {sample} from './drivers.mjs'

const drivers = [
  {id:'sway', seconds:[160,351], offset:[0,1]},
  {id:'glow', seconds:[1,2], offset:[1,4]}
]
const inputs = sample(scene, 1n, drivers, 144)
const pixels = render(scene, {...inputs, glow:[3n,4n]})
```

Save the driver array as JSON to use `--drivers FILE.json` for a single
export. From the repository root, with a fresh destination directory, run

```sh
mkdir /tmp/reed-144
node engine/living-bridge.mjs experiments/living/collection.living --scene reed-light --hz 144 --drivers drivers.json --out /tmp/reed-144/demo.qfp.gz
PP_PACK_DIR=/tmp/reed-144 nix run . -- --hz 144
```

The conventional export takes 66 samples per sway turn here. Relative speed error
is −7/1287. At 12 Hz the five-sample export runs 11/117 fast. Live phase
evaluation keeps the exact requested period at both rates. Clock periods
and overlapping component loops above 384 samples exceed the conventional QFP compiler.
Use a shared rate when switching native packs. The rate lives with the host.

`phase-proof.mjs` takes two different passes over a bounded v2 painting.
`enumerateBoundaryFrames` visits the Cartesian product of held-pose and
event boundaries. Each combination represents a constant region of phase
space, including states reached by scrubbing. `enumerateTransitions` visits
a complete sample loop for specific rational drivers and a chosen rate,
retaining state changes and checking the return to zero. A narrow event can
fall between samples. These passes reject oversized jobs. They cover the
declared finite model and cannot establish aesthetic quality or display safety.

The example builder records `sourcePhases` in each review file. The report
checks every pair of held frames when it fits 160 million variable-pixel
comparisons. Larger pairs receive `scrub: null` and a conservative variable
pixel count. The profile pass counts every transition including wrap.

| Painting | Held cells | Pixels ever varying | Largest arbitrary scrub | Largest 12 Hz change | First sample reaching it |
| --- | ---: | ---: | ---: | ---: | ---: |
| Reed Light | 652 | 732 | 626 | 29 | 2547 of 15811 |
| North Mole | 240 | 163 | 136 | 40 | 50 of 240 |

Counts measure changed RGBA pixels. They do not measure upload cost, flash
intensity or frame time. Tests replay the maximum pairs and compare both
adjacent frames of the 12 Hz witnesses in the native player.

### See what a performance covers

Load a matching take on any version 2 painting with a clock, edited and
huge ones included, and pick a pixel. **Trace
pixel through take** visits each change in the front two covering layers.
The slider jumps to the first millisecond of each interval. The summary
shows time spent across all visits and the longest uninterrupted hold.
It uses the recorded timestamps, including uneven spacing. A final key at
the end of the take contributes no extra time. An ink change without a
change of either owner stays in the same interval.

To check a compiled file instead, run the replay CLI with a point. It checks
the take binding and rebuilds the program before reporting named owners,
ordered intervals and a timestamp witnessing the longest visit for each
pair. The [workshop](../../studio/WORKSHOP.md) take gives 23 intervals at
(70,43) over six seconds. The passengers are above the saloon eight times
for 1,267 ms in total. The longest visit begins at 5,517 ms.

**Compare with exported timing** lists the front and hidden layers at
that pixel. The table keeps exported sample counts separate from recorded
milliseconds. Select a duration to visit the longest hold. An instantaneous
final position reads 0 ms. An absent pair never occurs in that column.
A performer can reach a combination outside the export by moving clocks
independently. The six-second workshop recording visits all three pairs
at (70,43) in the 17,280-sample export.

If the take misses a pair, the editor renders an example from the export.
The verifier searches in order through sample 8,192 for the earliest
omission. Beyond that search it labels an exact example without claiming
it came first. If solving the export exceeds its inspection budget, the
take remains available without the comparison. The CLI includes these
same results under `trace.comparison` with numeric layer indices.

### Retake a missing crossing

In **Compare with exported timing**, select a missing pair. The preview
shows its exported frame and the exact fraction of a turn on each clock.
Scrub the take to the desired cue, enter a positive number of milliseconds
and choose **Insert at cue**. This inserts a held pose for the whole scene.
The original recording resumes at the same instant, even inside a hold.
Leave any intentional omissions untouched. A cut can introduce abrupt
motion, so replay both ends of the hold before saving.

The comparison now shows time per pair in the previous and edited takes
when both use the same painting revision. **Previous take** swaps the two.
Save a copy before another edit to retain more than one earlier take.
The recording stays within the existing duration, frame and byte limits.
Preview and insertion never deliver recorded events to the journal.

### Compare edits from two tabs

Use **Layer → Local recovery → Save branch** in either tab. This downloads
a source-bound checkpoint with its history. Open the same original painting
in the other tab and choose **Compare file**, or **Compare checkpoint** to
read the browser's saved copy. Reviewing a file leaves the saved checkpoint
alone. Keep the original bundle alongside the branch. A branch depends on
the exact source, including layer order.

Choose a layer to compare both pictures at the same frozen pose. The
readout gives a bounding box in painting coordinates when pixels change.
Another layer can hide an edit. Review a different pose by opening the
comparison there. The original source is the default base.
If you both began from edited work, choose **Common ancestor** and
select the shared `.edits` copy before comparing. The editor checks the
source, checksum, layers and history of both files. You identify the
actual fork point. The files cannot prove descent. **Use original**
clears the selection.

With an explicit ancestor, only incoming changes that still differ from
your open layers appear. Returning to the original ink counts as an edit
if the ancestor used a different ink. Applying a choice also retains
the other outstanding layers. **Mark for later** keeps all outstanding
incoming edits without changing pixels. **Close preview** simply exits.

**Combine independent edits** can carry a colour change and a geometry
change together. It combines individual binary mask pixels when placement
and motion are unchanged. Conflicting inks, conflicting geometry and
combinations that would erase an entire mask require an explicit choice.
Keep the open layer or replace it with the branch layer. Applying one layer
is undoable and pauses automatic saving. Review the remaining layers
before replacing the saved checkpoint. Only the chosen result enters local
history. The imported branch's undo and redo steps stay with that branch.

Use **Checkpoint** after marking or resolving, then **Recover → Resume**
after reopening the source. For a portable review use **Save branch**,
then **Restore branch**. Restoring replaces the open history after
confirmation and leaves the browser checkpoint alone. Resume rebuilds the
comparison against your current edits. Choosing **Keep open layer**,
**Dismiss remaining** and deciding a layer are all undoable, even if the
visible frame stays the same.

Checkpoints with review state or review history use version 2. They
store source-relative changes for the ancestor and incoming alternatives.
Version 1 checkpoints still open. The history byte budget covers review
actions. An oversized action fails before editing. The same 1 MiB file
limit covers the whole checkpoint. A scene bundle carries the painting
alone, so keep the two input branches if a checkpoint would exceed it.
