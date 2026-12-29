# Joint editor

Serve the repository as static files and open [the editor](./index.html) at
`/experiments/living/rig/`. It works locally, requires no model and sends no
scene or track to a server. File imports and downloads use JSON.

![Evening Bell in the joint editor with the fifth pose flagged](evening-bell.png)

## Catch a loose lantern

1. Play **Evening Bell**. The fifth pose deliberately drops the lantern. Stop
   and choose **Next slip**. The red line shows the gap between the socket
   and the moving pin. The yellow pin belongs to the selected joint.
2. **Snap here** zeros the two offsets just for that key. **Pin loop** does
   this across the selected child's path. Both preserve turns and pose count.
   Watch the reflection, undo, then try dragging the pin back yourself.
3. For finer corrections use the arrow keys outside form fields or change the
   local offset and turn in the inspector. **Previous** ghosts the preceding
   pose, including at the seam. **Solo** removes layers hiding the rig.
   Hide **Pins** for the clean frame.
4. **Save project** to keep live links. **Export scene** for the scene lab,
   source renderer or compiler. Reopen either with **Open file**. An exported
   scene has independent baked layers. Keep the project for later changes.

## Review proposed repairs

Use **Review pins** to load `review.json` from the [local predictor](../../predict/). Open the exact original rig or its corresponding `repaired.rig.json` first. The review binds both project revisions including masks, links and turns. Save an existing project before predicting, keep that version and rerun the predictor after any further edit. Previous unbound reports must be regenerated. Web Crypto requires localhost or HTTPS.

1. With the original Evening Bell open, use the commands below to generate the report. Choose **Review pins** and load the printed file. The report opens on pose five. Compare the loose lantern in **Current** with its corrected reflection and lantern in **Proposed**. **Close view** centres both crops on the original pin.
2. Select another method to compare its proposed point. The chosen method is the suggestion used for the predictor's saved rig. All methods agree on this loose socket, but a swinging branch can have several plausible paths. **Next pin** follows decreasing disagreement, then wraps. The spread is the largest pairwise distance between proposals in canvas pixels. It does not estimate certainty.
3. **Keep pin** stages just that pose. **Remove choice** clears its selection. Outside-canvas proposals stay unavailable. Apply the staged choices together to jump to a corrected pose and refresh every linked layer. **Undo** reverses the batch. **Cancel** or Escape leaves the project unchanged. Save the new project separately.

From the repository root with Node 24, Python and CPU PyTorch:

```sh
export PY=python3
work=$(mktemp -d)
node experiments/predict/repair.mjs --dusk willow lamp --slip "$work/bell"
printf '%s\n' "$work/bell/review.json"
node experiments/living/rig/check-pins.cjs "$work/bell/review.json"
```

The last command checks a real predictor report and additional deliberately damaged, stale and out-of-bounds inputs in Chromium. It exercises mobile layout, staging two corrections, linked reflections, undo, redo and cancellation. The report checksum detects changed data. It does not authenticate authors. Only load trusted files.

## Bring in new art without losing the rig

1. Keep the rig project open. Use **Update artwork** with a revised plain scene, checked scene bundle or collection containing the same scene ID. The incoming scene supplies the plate, layer order, colours, masks, events and clocks. Keep a project file for every version that needs editable links.
2. Review the attachment and socket report. Existing parts keep their joint by ID even if the mask list was reordered. The default retains current joints, paths and clock selection. **Use revised joints, paths and clock** adopts the incoming hierarchy and timings while retaining attachment owners. The incoming scene must contain the selected clock. New parts keep their incoming assignments.
3. Linked shadows and reflections regenerate from their sources. Missing copies return immediately behind the source. When a copy differs from both its previous and regenerated form, inspect the incoming file separately before choosing **Replace independent edits to linked copies**. Cancel leaves the open project untouched.
4. **Apply revision** makes one undoable change. Review the whole loop and save the project. Missing sources, deleted parts, missing joints, damaged bundle digests and out-of-bounds results block the update. For intentional deletions edit the active rig first.

This is an update from a revised picture. Background changes in the incoming scene replace local background edits. Keep the original file if you want to compare later. **Open file** opens a whole rig project or a standalone scene without carrying local links over.

## Make your own

Open a [living scene](../README.md) with a rig, or select a plate, exact mask
or moving pose and choose **Rig layer**. Conversion keeps the original crop
and pose timing. A still starts with 12 identical keys on the first clock,
creating a clock when needed. Ripple layers can remain in the composition.

- **Add child** starts at the selected joint. Use **Place pivot** on the
  posed surface or set its rest coordinates relative to the layer origin.
  The parent list offers earlier joints to keep the tree acyclic. Removing a leaf returns its masks to the parent.
- Choose a part under **Attachments** and set **Follows** to its joint.
  **New part** seeds a full-layer crop with one pixel at the selected pivot.
  Paint or erase within the yellow crop in any pose. Edits are mapped back
  through parent turns to the same rest mask. All parts share the layer ink.
- The contact check assumes a welded pin at each child pivot. Each warning
  counts a child and pose with a nonzero offset in parent space. Intentional
  sliding can trigger it. A separate warning reports missing ink at the rest
  socket on either joint. Move the pivot or paint the missing pixel. This
  test does not infer a handhold from nearby silhouettes or measure visibility
  after other layers cover it.
- **Shift earlier/later** rotates one joint's keys by one slot. **Hold pose**
  duplicates the current slot for every joint, **Cut** removes it. These
  redistribute slots evenly over the same clock turn. The preview scrubs
  the chosen clock and parks others at zero. Poses per second affects preview
  only. Existing event phases stay fixed.
- **Read path** fills the track box with canvas landmarks in pose order.
  Alternatively paste a tracked or predicted JSON array, one `[x,y]` per
  pose. Use `null` for occlusions or keys to preserve. **Preview** overlays
  the fitted path in orange and measures the largest change and wrap step.
  **Fit track** applies it. Stiffness blends toward the authored offsets
  before integer rounding. Turns are preserved. For example, on a four-key
  path use `[[23,12],null,[24,11],[23,12]]`. No inference runs in the editor.
- **Link copy** places a shadow or vertical reflection behind the source.
  Shifts are measured from the source crop. To mirror into the strip directly
  below, shift Y by the crop height. Changes to masks, turns, timing and
  parent links propagate. **Detach** keeps the last copy as an editable rig.

The project envelope is `{rig:1,scene,links}`. Each link records source and
target layer IDs, mode, color, dx and dy. The editor checks the stored target
against regeneration on open. The plain scene keeps its original v1 or v2
schema. [Scene validation](../validate.mjs) applies to edits, including linked
copies. The editor needs at least one layer, a file up to 64 MiB and a full
preview within 16 million canvas pixels times layer count. Compilation has
its own [target limits](../../../NEXT.md). Large masks can slow dragging.
Undo history is in memory. An invalid edit or file leaves the last usable
scene available.

## Reproduce

From the repository root with Node 24, the repository Playwright dependency
and Chromium available, run

```sh
PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint" \
  node --test --test-isolation=none experiments/living/rig/model.test.mjs
CHROME="$(command -v chromium)" node experiments/living/rig/check.cjs
```

Without PLAYER the compiled comparison skips. It compiles the repaired
painting at 12 Hz and compares every scene pixel with native and Wasm at
samples 0 through 12 inclusive. Other checks exercise all 16 parent/child
turn pairs, a one-pixel seam slip, missing socket ink, invalid bounds,
stale links, occluded landmarks and conversion of Reed Light. The browser
check uses local request routing, edits and reopens downloads, injects a
broken mask and verifies recovery. Set SHOT to a PNG path for a screenshot.

## Reuse a local correction

**Local preferences** in Review hidden pins lets you compare the predictor's suggestion with your own previous choices on other paintings. This is optional. The first suggestion from those choices was less accurate than the original method on our [eight synthetic rigs](../../predict/#transfer-of-correction-preferences). The dialog keeps the predictor's original selection until you explicitly preview an alternative.

1. In a review, keep a pin on which methods disagree. Open **Local preferences** and enable **Download my choices when I apply**. Apply the corrections. The editor downloads `pin-choices.json`. Cancelling or simply saving a painting produces no correction file. The checkbox starts off each time. Undo in the editor cannot retract a previous download.
2. Open another rig and its review. Choose **Use choices** and select 1–32 files, each up to 128 KiB. A valid selection replaces any previous set. The selector lists the new order. **Preview first** displays the top local suggestion without keeping it. Select **Keep pin** to stage a change. Proposals outside the canvas stay unavailable.
3. **Clear** restores the original order. Staged choices stay put. Closing the review discards its local ranking. Export of new corrections stays disabled for the rest of a review once any preferences loaded. Start an independent review without files to record more decisions.

Each export contains fingerprints of the scene ID and rig structure, an integrity checksum, the chosen method and relative method losses for each informative pin. Positions, pose numbers, masks, imagery, paths and project names are omitted. Fingerprints can link files and are not anonymous. Keep the files local. Equal proposals provide no relative preference. The editor stores nothing across sessions and sends no choices to a service or training process. No neural network weights change.

### Try it with two independent studies

From the repository root with Node 24, Python and CPU PyTorch:

```sh
export PY=python3
work=$(mktemp -d)
node experiments/predict/check_choices.mjs "$work/studies"
node experiments/living/rig/check-choices.cjs
```

Open `study-1.rig.json` and review `study-1.review.json`. Try **Hold** at pose 2, keep the pin and explicitly export on apply. Open the corresponding second pair, import the choice file and try **Preview first**. These small synthetic vanes show different styles of movement and hide poses across the loop boundary. The last command exercises the download, reuse, cancellation, self-feedback and damage checks with Playwright.
