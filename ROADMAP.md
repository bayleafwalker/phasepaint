# Phasepaint · feature roadmap

The [delivery sequence](NEXT.md#shared-implementation-priorities) prioritises bounded playback, authoring and independent verification. Existing artworks serve as fixtures for specific capabilities. Keep further artwork development outside this programme.

**Put a living painting on a website as easily as a photograph.** Follow one harbour through the [two-minute ultrawide challenge](ULTRAWIDE.md).

The [living image programme](LIVING-IMAGE.md) gives highest priority to bounded portable media and artist-directed spatial and temporal authoring. Apply [embedding and conformance](sdk/) across all twelve features. Preserve the controls, cost and meaning of each edit when the work leaves the studio.

[Evolution record and new directions](EVOLUTION.md) · [Architecture](ARCHITECTURE.md) · [The year ahead](NEXT.md) · [Engineering direction](DIRECTION.md) · [Current scene tools](experiments/living/)

These twelve features describe what we want people to be able to do. The examples give us something concrete to build and use. The best implementation may combine features, follow a different route or grow beyond the examples. The [delivery sequence](NEXT.md#delivery-sequence) can move with the work.

The [waterfall compiler](experiments/signals/falls_edges.md) now offers
per-edge repair and [localized motion paths](experiments/signals/falls_contact.md). Follow the [playback evidence](assurance/river/#how-long-does-a-bright-edge-last)
when adjusting it. Preserve sharp spray while reducing persistent outlines.

## Where to work today

Follow the [agent authoring track](studio/agent/TRACK.md) for shared editing, visual inspection, material discovery, generator inputs and evaluation. [Run the local Studio tools](studio/agent/README.md).

The Phasepaint Studio tools below cover different parts of a painting and its delivery. Keep the editable sources alongside exports. A player file may contain only the decisions needed to draw the result.

[Build the integrated workshop](studio/WORKSHOP.md) to follow a corrected joint, a recorded gesture, an independently controlled camera and an artist backup through delivery.

| Feature | Working route | Where the evidence ends |
| --- | --- | --- |
| 1 · Inspect | [Trace a delivered pack](experiments/living/) by rebuilding its source and comparing native pixels and events. | [Inspect hidden coverage](studio/reveal/) from the compiled pack alone. Layer names still require source. |
| 2 · Maps | [Compare depth proposals](studio/maps/) around edges and [paint several maps together](studio/maps/#carry-a-surface-across-an-edge). | Artists still resolve ambiguous occlusions. |
| 3 · Phases | [Map named signals](experiments/living/performance.mjs) across paintings and [stream exact inputs](blood-native/life/) to the native player. | [Repair an offset](studio/reveal/#restore-a-missing-crossing) on the compiled grid. Free clocks in [TK01](sdk/media/TK01.md) follow the edition rate. Legacy JSON adaptation fills at 60 Hz. |
| 4 · Attachment | [Reconcile rigs by ID](experiments/living/rig/) and [repair missing pins](experiments/predict/) in parent coordinates. | Four [transfer repairs](experiments/predict/#transfer-beyond-the-willow) reproduced their edited sources, with up to 1 px RMS error against hidden original pins. |
| 5 · Weather | [Export Map room geometry](studio/maps/) and named material responses to the light desk. | A painted waterline directs local reflection height. A pack carries a selected weather geometry. |
| 6 · Depth | [Direct the camera](studio/spatial/) in a self-contained Blood viewer. | Finite viewpoints and cropped zoom. [Sparse backing](studio/spatial/#rehearse-a-turn) is available during rehearsal. |
| 7 · Light | [Grade mapped materials](studio/light/) and export SDR, P3 and PQ. | All 44 [test rasters](studio/light/MEASUREMENT.md) passed independent checks. [Pick a pigment](studio/light/MEASUREMENT.md#measure-an-ink-from-the-painting) to make three more. Instrument readings remain open. |
| 8 · Performance | [Reuse a TreeTuber recording](experiments/living/) with different scene clocks, then save native inputs. | The [event journal](experiments/living/journal.mjs) serializes browser writers. Keep JSON for editing. [Timed views](sdk/media/TK01.md) carry signal holds, camera edits and seeks into portable playback. |
| 9 · Footage | [Compile currents](experiments/signals/FALLS.md), [brush individual poses](experiments/signals/CURRENT-BRUSH.md), [hold a current](studio/current/) and [check all daylight joins](assurance/river/). | One fixed camera, including enclosed and disconnected regions. [Stroke checks](experiments/signals/CURRENT-BRUSH.md) cover local contrast separately. |
| 10 · Repair | [Seek a change witness](experiments/applications/change/) and step through departing and arriving owners. | Peak links cover four paintings at 144 Hz. [Three-way recovery](experiments/living/) retains unresolved choices, undo and redo. |
| 11 · Navigation | [Retain a Blood viewport](assurance/viewport/UPLOAD.md) and [measure Night Mail](experiments/limits/) on hardware through a virtual Wayland output. | Measured whole-board GPU energy and [native presentation feedback](assurance/display/). Optical response and whole-machine power remain open. |
| 12 · Delivery | [Recover an artist archive](experiments/applications/collection/) and [drive two hosts](experiments/applications/hosts/) by UTC or external inputs. | Source recovery covers rigs, takes, maps and a camera shot. [Paged playback](blood-native/transport/VIEWER.md) preserves the previous picture during loading. [Cache limits](blood-native/transport/PAGES.md#keep-motion-inside-a-decoded-group-budget) cover decoded groups only. The [paired LED validator](experiments/applications/hosts/) and [blinded review](experiments/applications/tasks/STUDY.md) await external observations. |

### Follow one edit through delivery

On [the project page](https://kotona.app/projects/phasepaint/#river-hours), switch between five currents and one or open [Current brush](https://kotona.app/paintings/current-brush/). For a local revision, [paint a timing correction](experiments/signals/CURRENT-BRUSH.md) and check the untouched pixels against native Blood. Recheck the joins under light changes. A [revision patch](blood-native/transport/REVISIONS.md) saves transfer for returning readers with the matching base. Keep full packs available for new readers. [Compare the opening and subsequent seeks](blood-native/transport/COSTS.md) before choosing a delivery layout. Measure a [short video loop](experiments/river-cost/) too when viewers only need a fixed cut.

Use [Glasswater](experiments/living/crossing/) for crossing motion and repeat with an independent artist. Track which boundaries a brush stroke invalidates, test the edited pixel neighbourhood as well as the entire join, and compare what an artist sees with the strongest computed witnesses. Preserve archived view links as paintings evolve.

## What the engine split should make possible

Use the [Phaseblood and Lifeblood work](NEXT.md#separate-temporal-evaluation-from-drawing) to improve three of the twelve features.

| Feature | What someone should be able to check |
| --- | --- |
| 3 · Phases | In Studio, scrub a named clock. Ask Lifeblood which pose and events it selects, even for a layer fully hidden behind another. |
| 10 · Repair | Freeze every clock and change a colour. Compare the pixels Phaseblood repairs with a full repaint. The pose choices and active events should stay identical. |
| 12 · Delivery | In Phasepaint Present, hold a subject across slides. Reopen that state in the Player and reproduce it through the SDK with the same program, turns and inks. Check that inspecting it leaves the event journal alone. |

## Author a painting

### 1. Open a painting and understand how it works

Give artists a readable project with a plate, named materials, layers, clocks, events and linked assets. Selecting a pixel should reveal its owner, the inputs affecting it and how to change it. When a file is missing or incompatible, point to the exact field or asset and offer a way to repair it while keeping the last usable version open.

Build on the [scene format](experiments/living/), versioned envelopes and collection digests. Preserve earlier QFP and QFP2 paintings. Keep feature declarations, dimensions, limits and asset integrity visible at import and export.

### 2. Turn source art into editable maps

Open a still or a sequence and propose object masks, relative depth, motion, light response and protected regions. Let the artist draw directly, correct a proposal or regenerate part of a map while preserving local edits. Show uncertainty around fine branches, arches and reflections. A depth estimate and a surface normal answer different questions, so keep both editable.

Extend the [map tools](studio/maps/) and [offline studio](studio/) with connected regions, segmentation, depth inference and tracking. Preserve provenance for generated paint, keep models optional and limit training to material cleared for that use.

### 3. Direct motion and colour independently

Let the artist freeze geometry and advance the shimmer on a wave, or stop the shimmer while the wave moves. Bind any named turn to a period, scrubber, wall clock or recorded signal. Show the next visible pose and the effect of changing the export cadence.

Use [exact phases](experiments/living/phases.mjs) for turns, bounded values for intensities and explicit choices for weather. Preserve all three meanings when recording and restoring a performance. Keep each material's dependencies small enough to understand and edit.

### 4. Animate connected subjects

A branch carries fruit, snow and a lantern. A hand holds a book. Let the artist pin joints, adjust timing and stiffness, and decide which objects move together. Offer editable paths from tracking or a learned motion graph. Make a slipping contact easy to find and correct through a complete gesture.

Build on [masked poses and joint trees](experiments/living/MASKS-AND-JOINTS.md). Compare pinned paths and [predicted motion](experiments/predict/) at reversals, occlusions and loop seams. Follow the motion into cast shadows and mirrored features. Preserve the artist's choice of held poses.

## Compose a living scene

### 5. Paint weather into the landscape

Let artists place rain behind an eave, snow on exposed branches and drifting cloud shadows across a valley. Weather can change the light, visibility, wind and surface colour together. Give the artist independent controls for local exceptions such as a sheltered courtyard or an illuminated window.

Use [editable weather maps](studio/maps/) and [reproducible generation](experiments/living/GENERATION.md). Keep falling particles in world coordinates and settled material on the receiving surface. Preserve the recipe, seed, source revision and corrections so the author can revisit the work.

### 6. Move the camera and reveal depth

Give the artist a camera they can move while painting. Show where a change of viewpoint reveals missing background, then let them paint or generate the hidden surface and inspect the reveal from both directions. Keep foreground cutouts crisp through pan and zoom. Let objects with visible side faces turn in three dimensions.

Combine [depth-ordered surfaces, backing and geometry](studio/maps/DEPTH.md) according to the subject. Preserve the reference composition, explicit occlusion order and local coordinates. Show how a portable export represents viewpoints that need geometry on a richer host.

### 7. Shape light across a day and across displays

Two walls painted the same at noon can catch the sunrise hours apart. Let the artist split their light histories, adjust a shared sky palette and pin a particular highlight. A window, its halo and its reflection should respond together while retaining their distinct colours.

Blend keyed daylight and weather colours before cycling. Carry [high-precision lighting](studio/maps/COLOUR.md) through authoring, wide-gamut preview, HDR presentation and an artist-controlled SDR rendition. Use [sparse interactions and shared curves](studio/maps/DIMENSIONS.md) to make large changes editable. Inspect highlight clipping, dark gradients and cycling seams on actual output paths.

### 8. Give a painting a memory and a live performance

Let a visitor return to a lamp they lit yesterday. Let a performer drive an avatar, switch between a landscape and a transparent overlay, and replay a take without needing raw camera or microphone recordings. Give users clear local controls for saving, deleting and resetting their history.

Distinguish predictable variations derived from a scene seed and date from personal changes saved by the host. Keep preview and scrub free of writes. Make duplicate delivery, clock changes, concurrent views, interrupted writes and unavailable storage understandable and recoverable. Preserve consent and device controls throughout.

## Revise and deliver

### 9. Turn recurring footage into editable motion

[Loop desk](experiments/signals/REEL.md) opens a native Blood capture or
a clip and restores detail in drawn regions. The workshop uses a deliberately
compressed eight-second crossing. Carry the original clocks into future
revisions so the water need not restart when the boat returns.

Let an author select a clip, inspect what repeats and revise the movement of a region without recoding the whole picture. Show the visual and storage consequences of each choice. Keep conventional footage available for regions that benefit from it, with audio on a separate host timeline.

Combine [exact dictionaries, phase cycles, low-rank components and spatial motion](experiments/signals/). Use Fourier phase and directional bands to move texture within painted boundaries. Count masks, indexes and residuals in size comparisons. Review cuts, drift, noise, occlusion and seams alongside the still-frame error.

### 10. Review and repair in the editor

[Joint review](experiments/living/rig/) can transfer local method preferences
between rigs. The [held-out comparison](experiments/predict/) favours
the original prediction. Explore whether visible motion and disagreement
can tell us when to trust an outside choice.

Make the editing loop usable offline. Solo a layer, step to its next change, compare before and after, undo, save, reopen and inspect the delivered frame. Show a defect at the pixel, layer and phase where it occurs. Link that detail to its surrounding gesture and whole composition. Keep keyboard controls and readable state descriptions available alongside the canvas.

Connect [Rillpaint](https://github.com/bayleafwalker/rillpaint), the [Studio scene editor](experiments/living/) and [native review](assurance/Review.md) through the same editable assets. Provide typed examples and repair guidance for agents. Rank suspicious regions with optional models and retain exact checks for locks, contacts, occlusion and order. Learn from corrections on unfamiliar paintings and from deliberate accents that a detector misreads.

### 11. Navigate large paintings smoothly

Let a viewer bookmark a place and an instant together. Preserve the world rectangle across displays and expose the detail available at each zoom. Compare [procedural views and paged assets](MEDIA.md#evidence-already-in-the-project) over the same journey, including an offline return to the bookmark.

The [native Phasepaint Player](blood-native/) can sleep until the next pose
or event boundary. Phaseblood clips sparse repairs to affected rows. Extend the
[paired measurements](assurance/VALIDATION.md) to panning viewports and
hardware uploads where the cost of each extra rectangle can dominate.

Let a viewer move from the whole landscape into a room without visible tile boundaries or broken reflections. Keep input responsive during loading and replace stale work when the viewer changes direction. Give the user a performance view that explains where the time goes.

Page visible tiles with margins for camera and pose reach. Combine sparse spans, dirty tiles and dense rendering according to the workload. Include former and current bounds, newly exposed paint and dependent reflections. Sleep during held poses and wake on input or visible change. Compare identical viewports on real displays, including 3440 × 1440 at 144 Hz.

### 12. Share one work across hosts

Keep the editable recovery archive separate from the [public playback package](MEDIA.md#from-studio-to-viewer). Give both versions, asset hashes, clock bindings and output profiles. Offer conventional exports alongside a shared player and an isolated embed. Show complete cold and warm payloads alongside scene size. Let an author preview what each target will preserve, open a collection offline and switch paintings without losing the current scene on a failed load. Support later edits and reliable rebuilds.

Carry the work into [desktop and web hosts, displays, games and embeds](experiments/applications/). Give a wall display dependable resume, a game predictable event control and a teaching figure a clear way to inspect time. Improve delivery with [shared tiles](format/album.py), delta spans and independently seekable compressed groups. Keep decoder cost, cold start and peak memory visible alongside download size.

## Evidence that guides the work

[Validation record and limits](assurance/VALIDATION.md) · [Run the independent study](experiments/applications/tasks/study.html)

Keep verification close to the feature it protects. The examples below are reusable ways to find defects and make improvements visible.

- **Input and recovery.** Exercise truncated input, stale bindings, duplicate names, invalid coverage, over-budget assets and damaged collections. Check that bad input leaves existing work usable. Model switch, abort and journal interleavings and replay counterexamples in the hosts.
- **Time and events.** Use integer ratios and checked arithmetic. Select held poses with `floor(numerator × pose_count / denominator)`. Test half-open intervals through zero, boundary neighbours, off-grid poses, distant seeks and the 160/351-second turn at 12, 60 and 144 Hz. Report signed speed error for explicitly approximate exports. Separate single-frame claims from transition claims under a particular driver.
- **Visual coherence.** Compare native, Wasm and independent reference pixels. Inject a frozen clock, shifted mask, reversed layer order or one-pixel error. Inspect intermediate poses, seams and the complete painting at fit and detail scales. Matching players can reproduce the same artistic mistake.
- **Delivery cost.** Compare idle, local movement, dense weather and random motion on named hardware. Separate submission, GPU completion, presentation, missed frames, memory and power. Record median and tail timings. Measure the effect on artists through correction time, lost work and the quality of the result.
- **Scope of claims.** Keep source revision, exact inputs, permissions and reproduction steps with each result. Distinguish exhaustive finite checks from sampled observations. A long mathematical period does not establish perceived variety. A changed-pixel count cannot certify flash safety.
