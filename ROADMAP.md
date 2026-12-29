# Twelve months to a portable living painting

[Next twelve months and release decisions](NEXT.md) · This page tracks the original twelve experiments.

[Try the scene lab](https://bayleafwalker.github.io/phasepaint/experiments/living/) · [Implementation status and tests](experiments/living/)

All twelve areas have an initial experiment. The monthly checks below describe the release target. The 64 × 32 Reed Light fixture and 96 × 48 North Mole painting now share an editable collection, offline generation tools and native QFP export. See the [release checks and limits](experiments/living/README.md). Both lab scenes now take exact named phases. North Mole exercises cropped masks and a jointed signal. The browser journals sampled event entries locally and the native player can switch compiled packs. The [Orchard study](experiments/directions/#the-colour-of-a-day) also runs as a portable indexed plate and a native clear-day loop. The interactive Orchard still requires WebGL for its moving geometry, local history and deep zoom.

## Product target

Deliver one painting that can be authored and revised offline, combines hand-authored and generated layers, and opens identically in the browser and native player. Blood remains the small deterministic core for clocks, table evaluation and layer operations. Editing, asset preparation and expensive generation happen outside playback. A painting is a portable, inspectable bundle. The player does not download models, run arbitrary visitor scripts or depend on a service.

The year is a sequence of small, independently useful slices. Each slice must build and check offline against a fixture. The monthly order gives an integration path, but no slice should require the next one to exist. Keep prototypes as separate modules until their contract and checks are useful. Do not turn every experiment into a player feature.

## Shared contract for the twelve slices

Use a small versioned scene manifest as the boundary between tools and players. A v1 scene needs the following fields.

- `id`, `version`, canvas dimensions, named phase inputs
- a bounded list of layers, each with a stable id, kind, z-order, asset references and deterministic parameters
- named materials, held poses and cyclic event intervals
- optional bounded events and review landmarks
- asset hashes and declared encoding, so missing or changed inputs fail clearly.

The manifest describes data, not executable scripts. Each layer kind has a narrow schema and limits. Unknown versions, kinds, references, dimensions, counts or out-of-range values are rejected before large allocation. Playback is a pure function of scene plus named phase ratios. Persistent viewer state is separate. Use existing QFP/QFP2 packs as an initial compiled layer representation and retain old packs as fixtures. Keep shader code separately reviewed, as DIRECTION.md requires.

## Monthly slices

### 1. Scene envelope and strict validator

Define the v1 envelope and an offline validator with one minimal scene fixture. Emit structured errors with field paths. Keep the existing QFP pack playable. No player migration yet.

- Accept the fixture. Reject unknown version, excess dimensions/counts, duplicate ids, missing references and truncated input before allocation. Include one injected malformed case for every check family.

- This makes later work share a boundary without claiming that all existing formats already fit it. Pick small explicit limits now. Version rather than silently widening semantics later.

### 2. Plate, mask and material assets

Add manifest references for a plate, exact binary masks and named materials. Provide an offline asset inspector that reports dimensions, palette/material coverage and hashes. Use a copy of the lighthouse fixture.

- Round-trip masks byte-for-byte. Reject mismatched dimensions, palette overflow, empty required masks and hash mismatch. Confirm material names map deterministically to existing palette banks.

- Exact masks preserve painterly edges and are easy to diff. Automated segmentation remains a proposal step. Studio results show the simple connected fill beat SAM on the bundled lantern.

### 3. Named clocks and direct time evaluation

Drive each input from a rational period in seconds, a scrub or externally supplied phase. Derive a joint loop and signed speed errors for each integer-tick export. Verify arbitrary held frames separately from transitions under a named sampling profile.

- Compare all ticks over a short loop, distant seeks, negative/large time normalization and wrap. Repeated evaluation at the same time must return identical output.

- Integer clocks are portable and inspectable but quantized. Do not promise astronomical accuracy; Tidebook’s invented civil and seasonal rhythms are presentation choices.

### 4. Authored motion layer

Add one constrained authored motion kind: a masked region with integer offset keys, interpolation/hold policy and optional pinned anchor. Compile to the current displacement/sprite operations, with a still fallback.

- Verify anchor rigidity, bounds, occlusion order, direct seek and loop closure on a tiny synthetic subject plus a lighthouse crop. Reject any path that escapes declared bounds.

- Integer authored paths preserve exact pixel art and make good review targets. Learned tracking can suggest points but cannot own the final path. Studio CoTracker/RAFT results still require correction and occlusion review.

### 5. Generated layer recipe

Add a deterministic offline recipe for one generated layer, such as a regional light cycle or ripple field. Record source hash, recipe version and seed. Bake output to ordinary masks/tables so playback needs no model.

- Same inputs and seed produce identical bytes. Different seed changes only the declared layer. Test a malformed recipe, static fallback, bounded output and all output hashes.

- Generation is useful when it proposes editable material and can be reproduced. Keep model weights and dataset permissions out of the player bundle. The longform lighting compiler is a realistic first recipe. It also showed that automatic colour grouping can cross unrelated objects.

### 6. Ordered layer compositor

Define compositing for plate, palette/motion and generated layers with explicit z-order, mask coverage and integer source-over. Provide a small independent scalar reference. Add the Blood implementation only for operations needed by the first painting.

- Exhaust tiny colour/coverage combinations, exercise overlapping masks in both orders, and compare Blood, scalar and browser output per pixel. Freeze one layer and reverse one clock to confirm the review catches semantic faults.

- Explicit ordering costs some compactness but prevents hidden host-specific painter order. Keep operations few. Do not make a generic scene graph or shader language.

### 7. Events and viewer state boundary

Add optional bounded named events over cyclic phase intervals and a small explicit viewer-state record for pause, selected view and local authored additions. Score evaluation stays stateless. Journal updates are a separate operation.

- Replay the same event sequence from the same snapshot and compare state/output. Verify seeking or previewing does not write state, duplicate event delivery is handled, and storage failure still permits a session-only view.

- Tidebook demonstrates that a painting can respond to visits and planting, while also exposing multi-tab overwrite and clock-setting ambiguity. Start with local, versioned state and define conflict behavior. Defer sync and accounts.

### 8. Offline inspection and editing

Add a local browser editor view to select a layer, show its mask and bounds, edit a few path/clock values, and save the manifest/assets. Include a diagnostic overlay for layer ids and order.

- Open the fixture without network, save/reopen and compare canonical manifest and asset hashes. Reject invalid edits inline and verify a saved scene opens in the current viewer.

- Begin with inspectable data and small targeted controls, not a full painting application. PNG mask editing remains available in ordinary tools. The editor should make the project easier to understand, not hide it.

### 9. Preview, seek and compare workflow

Add tick stepping, direct seek, layer solo, onion/ghost comparison and before/after crop capture to the editor preview. Use the same scene evaluation interface as playback.

- Compare previews against the native reference on selected ticks and wrap. Ensure solo mode preserves the target layer’s clock and that preview does not persist viewer state. Capture artifacts with scene and tick provenance.

- This makes artistic iteration faster but does not validate intent by itself. Keep exact pixels and explicit landmarks visible. Attractive playback is not evidence that motion is correct.

### 10. Portable bundle and player delivery

Package manifest, referenced assets and compiled layer data in a versioned bundle with an index and hashes. Add open/export paths to browser and native tools. Keep a standalone QFP export for compatibility.

- Bundle/unbundle without byte changes, open a two-scene bundle, select/seek/switch at runtime, corrupt an asset and test unsupported-version errors. Run without network and with a cold cache.

- Album/PFA experiments show shared tiles can reduce some collections but expansion has a memory cost and unrelated plates may compress worse. Ship the simplest bounded encoding first. Measure cold load and peak memory before adding a second codec.

### 11. Validation and review report

Turn the existing native review into a scene-level report for layer bounds, rigidity, occlusion, direction, phase, lit area and loop closure. Add generated valid scenes and an independent scalar compositor comparison.

- Inject frozen/reversed clocks, shifted masks, wrong layer order, wrap discontinuity and a one-pixel compositor error. Require precise first-failure coordinates and layer/tick. Compare browser/native pixels on the representative fixture.

- Cross-runtime parity proves agreement, not that the chosen motion is good. Keep artist landmarks and visual contact sheets alongside mechanical checks. Use property tests to explore combinations, not to replace authored examples.

### 12. One living painting, complete

Author and deliver one compact scene that combines the plate, a hand-authored moving subject, a generated light/water layer, clocks, one viewer-facing event and local persistent state. Include editable source and a compiled portable bundle.

- From a clean offline setup, validate, build, review, open in browser and native player, seek across the loop, edit/rebuild a layer and compare representative pixels. Verify deterministic rebuild, asset integrity, state reset and unsupported-feature rejection.

- Spend the final month on coherence and legibility, not a wider feature list. If the scene requires a new generic primitive, prove it with a small fixture before putting it into the painting.

## Evidence and scope

QFP2 already carries multiple tracks. The album experiment tests shared tiles. Longform proves direct-time playback; Tidebook tests long clocks and local history. Studio tests editable masks and motion proposals. Agent-trial tests Blood diagnostics and guarded Wasm. Native review and browser comparisons establish exact parity paths. Giga and limits show that large procedural worlds and GPU throughput are possible, but they are separate shader experiments and should not dictate the first portable scene format.

The roadmap does not assume generated motion is artistically correct, that a model improves authoring speed, that compression saves playback cost, or that browser parity implies scanout behavior. Each month should produce a small fixture, deterministic offline check and a reviewable artifact before integration. Keep claims tied to those results.
