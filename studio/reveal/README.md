# Inspect the layers at a crossing

Build a standalone HTML file in a new location. Set PLAYER to the native
Phasepaint binary built from this checkout.

```sh
node studio/reveal/build.mjs /tmp/glasswater.html
CHROME="$(command -v chromium)" node studio/reveal/check.mjs
PP_REVEAL_HTML=/tmp/glasswater.html node studio/serve.mjs 8766
```

Open the file offline or visit /reveal/ on the local server. Pause Glasswater,
pick a pixel and choose a possible pairing to place every slider at a
witness. At (80,43), 74 Blood probes cover ten pairs in 5,184 independent
phase cells. Try (80,71) for the corresponding reflection. Save the view to
return to a particular crossing. Open another compiled painting to inspect
its layer numbers. Its original artwork and named authoring layers stay in
the source project. The tool can inspect hidden ink even where the displayed
colour stays constant.

The [coverage calculation](../../experiments/living/lifeblood/#inspect-a-crossing)
describes which pairs can appear. A driver can skip some of them. Review motion
at the intended sampling rate as well. The offline check compares 18 witnesses
with the native CLI, tests invalid input recovery and checks narrow screens.

## Which crossings actually play?

Select **Use exported timing** to switch from independently adjustable turns
to the exact sample schedule in the pack. At (80,43), the default 144 Hz
export visits eight of the ten possible pairs. It shows the egret over the
lamp for 96 of 5,184 samples. Choose the row to inspect sample 324. The
witness is one occurrence and need not be the earliest. Play then resumes
the free preview. A sampled count describes this schedule only.

The [solver](../../experiments/living/lifeblood/reveal.mjs) combines clocks
one at a time. Suppose the prefix repeats every P samples and the remaining
clocks every S. Two prefix times with the same two owners can be merged if
they agree modulo gcd(P,S). Their possible continuations are then identical
up to a permutation. Extend each retained time by multiples of P through
the next joint period and sum multiplicities. Use integer arithmetic for
periods, witnesses and weights. The 5,184-sample case needs 3,168 joins
and 1,921 probes. Tests cover synchronized, offset and stopped clocks,
32 comparisons against enumeration and a period beyond safe JS integers.

Interactive inspection stops before exceeding 100,000 samples for any
clock, 150,000 probes, 400,000 joins or 50,000 retained classes at one
stage. Switch back to independent turns for an exact unscheduled view.

## Carry a saved view across an edit

Build the workshop example or supply two trusted source envelopes with
`scene` and `drivers` in scene clock order. Both editions must have the
same dimensions and compile at 144 Hz. The saved view must belong to
the earlier expanded program. Keep both generated pages local if the
artwork is private.

```sh
node studio/reveal/editions.mjs "$out/review.html"
node studio/reveal/editions.mjs "$out/custom.html" earlier.json revised.json
sdk/native/build.sh
node studio/reveal/check-editions.mjs
```

Open the file offline or supply `PP_REVISIONS_HTML` to the Studio
launcher. **Try the gate** opens the included example. The revision
reverses clock order, recolours the lamp, renames the bird and changes
the timing of flight. Its selected pair remains visible in the posed
picture. The pair appeared in 96 of the earlier 5,184 samples and
never appears on the revised schedule. **Visit earlier crossing**
compares the two exports at one such sample. The lens can seek through
the full unsigned 64-bit sample range without changing the saved pose.

Clock names determine initial assignments. Select zero before reusing a
clock assigned elsewhere. A zero assignment means unpinned at 0/1.
Layer names are checked first. For unmatched names the inspector looks
for the same authored geometry under the corresponding clock, ignoring
ink. Ambiguous shapes remain labelled. A shared name cannot guarantee a
shared meaning. Review the two stacks before saving. Keep the earlier
view and use **Save revised pack** followed by **Save revised view**.
Open the revised pack first in the standalone inspector, then its view.

## Carry a camera into a revision

In **Through the lens**, select the subject to follow or click the
revised canvas to set a point. The menu groups authored links, inferred
translations and ambiguous choices. Matching uses the actual Blood pose
silhouettes. The artist still chooses the pair. An optional top-level
field in the revised author file can identify one-to-one correspondences.

```json
{"layerLinks":[["egret","heron"],["lamp","lamp"]]}
```

Links refer to layer IDs in the earlier and revised scenes respectively.
Unknown or repeated endpoints fail the build. A link alone cannot tell
where a point went when the silhouette changed. Use manual placement in
that case. Both paintings must have the same world dimensions.

Save the **Revised .pp** painting and **Revised .pr** request together.
The same controls for the earlier painting preserve the comparison.
The revised PP01 embeds the exact gzip pack with the clock names in
revision order. If any driver ID falls outside the PP01 naming grammar,
the whole directory uses positional names. The editor still projects the
assignment by driver ID. The raw gzip export is a different file identity.

* **Saved pose** holds all clocks at their displayed ratios with sample zero.
* **Compare sample** follows both schedules at the specified unsigned
  64-bit sample. **Keep pinned clocks when seeking** carries held ratios
  through clock reassignment while leaving other clocks free.
* **Open earlier view** accepts an earlier PR01 for the exact embedded
  edition. Its centre selects the subject. Translation preserves the
  viewport extent and output size, clamping the camera to the world
  edges. New lenses clip their 17 × 17 crop at the edges. PR01 stores
  the resulting camera at this instant. Following a moving subject at
  another sample requires another evaluation in the editor.
* **Save transfer history** records both JSON views, identities, layer
  choice, clock assignments, dropped clocks and both requests in base64.
  A supplied original PR01 is preserved separately. Keep the two paintings
  alongside this local record. For replay, use the individual PR01 files.

```sh
sdk/native/out/mole revised.pp --request revised.pr > revised.rgba
```

The offline Chromium check moves a lamp six pixels, compares the lens
with SDK and native pixels, reopens a pinned request at the maximum
sample and translates a 40 × 26 camera with 320 × 208 output. It also
checks rejection of an incompatible edition. Set PP_ARM_READER to the
absolute path of the extracted ARM64 phasepaint-render to repeat four
of the native comparisons through qemu-aarch64.

## Restore a missing crossing

When a revised pair is visible in the posed painting but absent from
the schedule, choose a clock in **Bring the revised pair into playback**.
The closest offset for each eligible clock is shown in turns. Select
**Match or exceed the earlier fraction of samples** to give the pair
at least its earlier share of the loop. The editor previews the first
recovered sample and lists every changed front pair count at this pixel.
Save the adjusted pack separately. This changes a clock for the whole
painting, including events. The source drivers and both input files
stay unchanged. The new pack needs a new view identity.

For the included gate, moving flight by 253/1296 of a turn restores
four samples. Moving it by 276/1296 restores 96, starting at sample
984. The new flight offset is 600/1296. The second choice also puts
the bird over the punt for 144 samples. Matching the earlier frequency
does not recover the earlier timing or guarantee a continuous hold.

The [solver](retime.mjs) fixes all periods and changes one integer
offset on the existing clock grid. At each residue it asks Blood
which layers would cover the pixel. Only layers through the second
visible owner matter. A sample where two clocks disagree cannot be
repaired by changing one. For each remaining clock, rotate the valid
intervals by each failing residue and sum their contributions. This
counts every offset without rerendering the entire sequence per edit.
Ties prefer the higher count. A budget message means the search could
not finish within its work allowance. The browser check enumerates all
5,184 repaired samples and compares the native and Wasm witness frame.
The independent small schedule checks run with
`node --test --test-isolation=none studio/reveal/retime.test.mjs`.

## Carry brush work to a moved mask

Use a [gesture archive](#what-one-brush-mark-costs) and a revised
source envelope containing `scene` and `drivers`. The archive identifies
the earlier source and every local brush coordinate, including a return
to the original ink. A revised layer with the same name is matched
directly. For a rename, add a top-level entry such as
`"layerLinks": [["punt-7", "boat-side"]]` to the revised envelope.
A link is an artist's decision. Each target can be used once.
The world and layer kind must still match. A change to local mask
dimensions requires explicit registration as described below.
Position, colour, layer order, pose path and timing can change.

Set PLAYER to the Blood executable and use a new directory each time.

```sh
node studio/reveal/transfer.mjs pass1 brush/gestures.json revised.json
```

The [transfer tool](transfer.mjs) compares the earlier, painted and
revised coverage at each mask coordinate. It preserves independent
edits, applies missing corrections, and counts matching edits once.
Two binary changes from the same starting value agree. A stroke that
deliberately returned a pixel to its earlier value may disagree with
the revision. With just one journal, the revised input describes only
its final coverage. To preserve deliberate returns on both branches,
append `--revision-journal other/gestures.json` on every pass.

Both journals must start from the same scene. Replay the second journal
on that fork before moving or cropping the revised subject. For every
transferred mask the second replay must agree with the revision on the
registered overlap. The revision still supplies its own timing, path,
other layers and pixels outside that overlap. New strokes outside the
journal can invalidate this correspondence. Save them before transferring.

### Register a crop

Put `"maskOffsets": [["punt-7", -1, 0]]` alongside `scene` and `drivers`
in the revised envelope when cropping one column from the left of the
earlier punt. Each row gives the earlier touched layer and the signed
integer offset added to its local coordinates to find the corresponding
revised pixel. Padding one row above the subject gives a vertical offset
of +1. A world-space move alone needs no offset. Each pair of rectangles
must overlap. Scaling and rotation need separate authoring work.

The review outlines the registered locations even where one side is
outside the crop. **Omit mark** accepts the crop for that touch.
**Extend mask** restores an ink pixel with transparent padding around
it. This choice is available only if the expanded rectangle fits the
world at rest and throughout the revised pose path. A clear pixel outside
the crop requires confirmation to omit it. To change the registration,
edit the envelope and start a fresh review. The report records the
input offset and, after expansion, the adjusted output offset. Both
choices preserve the registered camera through the crop.

If decisions remain, open `pass1/review.html` offline. The outlined
pixel identifies the same registered point on both masks, with an eleven-pixel
neighbourhood on each side. Choose the brush or the revision, move
to the next unresolved cell, and save decisions. Resume unfinished
reviews with the same command below. Decisions are bound to all
inputs and the ordered conflict coordinates. A changed input needs a
fresh review. No pack is compiled until every choice is resolved.

```sh
node studio/reveal/transfer.mjs pass2 brush/gestures.json revised.json decisions.json
```

Open `corrected.html` for standalone playback or `compare.html` for
both paintings. The comparison pairs `painted.pp` with `corrected.pp`.
The original revised bundle is `revision.json`. Open it in the living
editor and restore `corrected.edits` to undo changes one mask at a time.
Keep `corrected.json` for the corrected scene and custom drivers. Mask
coverage must still contain ink. The tool refuses a transfer that would
exceed the editor's undo budget. Keep review files private because they
contain local artwork and decisions.

To bring a saved view from the exact painted PP01, supply the PR01
and an earlier touched mask name. Use `-` for the decisions file
when there are no conflicts.

```sh
node studio/reveal/transfer.mjs pass3 brush/gestures.json revised.json decisions.json painted.pr punt-7
sdk/native/out/mole pass3/corrected.pp --request pass3/corrected.pr > frame.rgba
```

The view follows the selected mask's registered origin at that sample, including
the pose displacement under each edition's clock schedule. Holds follow
driver IDs across reordering. A missing held driver stops export.
The output size and sample stay fixed, and the translated camera clamps
to the world. The offline file opens on this same view. The report
includes the resulting camera origin, event names and RGBA SHA-256.
The saved camera represents one instant. Further playback follows the
revised clocks from there.

### Inspect a transferred mark during playback

A transfer that changes coverage also writes `visibility.html`. Open it
offline to compare the revised scene immediately before and after the
merge. Both sides use the same timing and pose paths. This isolates
the correction from earlier changes to position, ink and lighting.

Choose a layer and a changed pixel. The strip covers 720 samples by
default, five seconds at 144 Hz. Choose up to 4,096 consecutive samples
starting at any unsigned 64-bit sample. The interval ends at the final
sample if reached first. A supplied painted view sets the starting
sample and any held clocks. Clear **Keep saved clock holds** to inspect
the ordinary schedule. The crop follows the selected cell, including
when a later layer hides it.

- **Visible** means reversing just this edit would change the final colour.
- **Covered** means a higher layer owns the cell.
- **Same colour** means the exposed correction matches the ink below.
- **Changed by all edits** compares the actual before and after colours
  at that point. Another edit crossing this point can change the total
  even while the selected cell stays covered.

Use **Next change** to move between changes of ownership, visibility or
combined effect. **First visible** searches only the chosen interval.
The two PR01 downloads preserve the selected instant, holds and local
crop without its outline. Save the revision PP01 from this page for the
before request. Pair the after request with `corrected.pp`. A PR01 records
one crop and does not continue following a moving mark.

The [visibility check](visibility.test.mjs) compares all 720 samples of
a synthetic moving light against native playback of both packs. It
also compares every pixel centre of the enlarged browser crops against
fresh native draws at four boundaries. Run the tests with PLAYER, CHROME
and the native SDK reader available.

```sh
node --test --test-isolation=none studio/reveal/*.test.mjs
```

### Find fleeting marks

In `visibility.html`, expand **Find fleeting marks across all layers**
and choose **Search all marks**. This searches the chosen time window
and clock holds across all changed cells. A group contains cells with
the same visible samples. Covered cells and exposed ink of the same
colour both count as invisible. The single-mark strip distinguishes them.

The inspector jumps to the shortest fully observed appearance. Windows
that touch a search boundary have uncertain duration and rank after
complete ones. Marks that never show in the interval come last.
**Next mark in group** visits another pixel with the same timing.
The crop and both downloadable requests follow each jump.
Change the sample range or holds to invalidate results. Cancelling an
unfinished search leaves the single-mark inspector usable.

Enable the fixed camera to check the actual destination. The strip
separates marks missed between sampled pixel centres from those outside
the camera. Search for lost marks to jump to those intervals. Both
requests then preserve the exact output dimensions and framing shown
below the enlarged detail crops.

The Blood batch query selects the scene's layer poses once per batch
of up to 4,096 points. Each point tests one independent toggle in the
corrected stack. The editor reuses the first result for an identical
vector of layer poses, since this profile has fixed opaque inks.
The packed visibility matrix takes at most 8 MiB for 16,384 cells and
4,096 samples. Group keys, results, scene storage and the browser UI
require additional memory. Exact bit strings distinguish groups whose
visible durations are equal but whose timing differs.

The full-budget synthetic curtain test alternates two poses on every
sample. It found two groups of 8,192 cells with one-sample appearances
at opposite phases. One local Node run including compilation took
2.66 seconds before pose reuse and 0.57 seconds after. Scenes with
unique poses cannot benefit from this reuse. The test compares the
selected sample for every cell with its expected phase. Smaller
fixtures also compare the groups to pointwise Blood stack queries.

## Reopen a marked branch and inspect its edition

Save the original bundle in the [living editor](../../experiments/living/).
Use **Save branch** at the shared fork and in both tabs after editing. Set
PLAYER as above and supply a fresh output directory for each pass.

```sh
node studio/reveal/recover.mjs pass1 start original.json fork.edits mine.edits theirs.edits
node studio/reveal/recover.mjs pass2 resume pass1/archive.json gate-0 combine lamp keep
node studio/reveal/recover.mjs recovered resume pass2/archive.json
```

Use the actual layer names in `review.json`. Its `pending` list names
conflicts and counts independent mask edits when available. Choose
`combine` for compatible strokes, `keep` for the local layer or `replace`
for the incoming layer. An explicit return to the original ink counts
as a change from the fork. The `inherited` list compares the current
painting to the fork, including changes made in earlier passes. A pending
choice still shows the local result. Occlusion can hide a changed field.

Open `compare.html` offline and choose **Compare at zero phase** to find
the first visible change with all clocks at zero. A returning visitor's
saved crossing can instead be opened against the compiled ancestor.
Choose a matching silhouette under **Follow**, or click the revised
painting to place a point. Review event times after changing a clock.
Supply `current.json` when saving an adjusted source. That separate export
leaves the branch archive unchanged.

To resume painting, open `original.json` in the living editor and use
**Restore branch** with `current.edits`. Undo and remaining decisions
travel together. For another command-line pass, `archive.json` alone
carries the original inputs and ordered decisions. Keep it private.
Its checksum detects damage. The artist still identifies the fork.
Finish an open local review before starting a new one. The tool uses
the editor's default drivers for bundles. Supply a scene and drivers
envelope for custom timing. The 1 MiB source and checkpoint limits,
history budget and 144 Hz compilation constraints apply.

Run the archive and schedule checks with PLAYER set.

```sh
node --test --test-isolation=none studio/reveal/{recover,retime}.test.mjs
```

## What one brush mark costs

Save a source envelope before and after a mask stroke. Build the offline
review with both files. To place a precise mark from the command line,
`mark.mjs` toggles the listed mask-local pixels once each, starting at
(0, 0) in the top left. It writes a new source file. For example, to
toggle two pixels on a gate mask in Glasswater, run

```sh
node studio/reveal/mark.mjs earlier.json painted.json gate-0 0 0 1 0
node studio/reveal/editions.mjs cost.html earlier.json painted.json
```

Open **Compare at zero phase** or a saved crossing. The cost panel appears
when exactly one mask or masked pose changed coverage and every other
source field and driver stayed fixed. All coverage differences between the
two saves count as one mark. Save after each stroke for individual costs.

* **Changed colour** counts differences in the complete rendered frame.
  **Same colour** counts exposed edits that match the ink below. **Covered**
  counts edits under later layers. Two extra Blood draws isolate the layer
  against a contrasting palette. Seek to see the split change with motion.
  Both sides use the earlier phases for this count even if the lens has
  different assignments.
* **Spans** compares compiled run endpoints within each pose. Changing an
  endpoint removes one span and introduces another. Added ink can reduce
  storage by joining runs. In the shutter fixture a single dot joins two
  spans in each of three poses, saving 24 expanded bytes. It starts hidden,
  matches the background at sample 48 and changes colour at sample 96.
* **Bytes** compares the entire expanded LFB1 and the actual gzip files
  produced by the native Blood compiler. These sizes exclude the viewer.
  Compression can change elsewhere in the file. Neither count measures
  frame time or energy.

## Keep stroke order through a retime

In the living editor, save the original bundle before painting. After a
series of mask strokes, choose **Save branch** once. With PLAYER set, run

```sh
node studio/reveal/gestures.mjs brush capture original.json painting.edits
node studio/reveal/gestures.mjs recovered resume brush/gestures.json
```

Each applied undo step becomes one gesture. Capture requires a complete
history of mask edits. Pending reviews, lost undo steps and mixed edits
cannot reliably identify the strokes. The original branch keeps any redo
tail. A bundle uses the editor's default drivers. Supply the original
scene and drivers envelope in place of the bundle for custom timing.

You can also author a sequence as JSON. Each row gives the mask name
and a flat list of local x, y pairs. Duplicate points within one row
toggle once. For example, with the Glasswater source, save this as
`strokes.json`.

```json
[
  ["gate-0", [0, 0, 1, 0]],
  ["gate-0", [0, 0]],
  ["gate-0", [0, 0]]
]
```

```sh
node studio/reveal/gestures.mjs brush start earlier.json strokes.json
node studio/reveal/gestures.mjs further resume brush/gestures.json more.json
node studio/reveal/gestures.mjs timed resume brush/gestures.json --retime adjusted.json
```

Use a new directory for each pass. For the last command, change only
the drivers in `brush/current.json`, or supply the adjusted source exported
by the crossing repair controls. The inspector checks that the painted
scene is identical. A later retime replaces the revised schedule and keeps
the original for comparison. The private `gestures.json` contains the
source, ordered points and timing needed to rebuild the review. To undo
strokes in the editor, open the generated `original.json` and restore
`current.edits`. Large edits can exceed the editor's undo budget. The
archive preserves the full sequence independently of that budget.

Open `compare.html`, choose **Compare at zero phase** and seek in the lens.
**Which strokes survive?** starts at scheduled sample zero, including any
authored offsets. It compares both schedules at the same sample. For
each touch the inspector checks the colour when applied, then tests
visibility against the final stack. Two toggles of one mask pixel cancel
as a pair. A third receives the surviving edit. Marks on separate layers
can cover one another without cancellation. Same-colour results count
separately. Per-layer counts describe each contribution and can overlap
at a single displayed pixel. The inspector checks the reconstructed
stack at each touched world pixel against the final Blood program.

The compiler measures each successive save at the original timing and
reports the final gzip difference from retiming separately. The review
allows up to 128 gestures and 16,384 coordinate pairs, with a 256 MiB
cumulative expanded budget for the original and gesture versions. These
are authoring work limits. Playback uses the ordinary final pack.

For a clocked water edge, [direct the water](../current/README.md#direct-the-water) to inspect pose ownership, carry edits into a recut and export a Blood painting.
