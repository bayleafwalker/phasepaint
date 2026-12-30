# Phasepaint and Lifeblood · the year ahead

## Shared implementation priorities

1. **Portable bounded playback.** [Blood projection](sdk/#sleep-through-an-unchanged-view) now compares pose coverage at the destination, including reverse clocks and hidden motion. The [admission contract](sdk/#admission-and-deadline-checks) now covers four work bounds. [PN01 viewport deadlines](sdk/panorama/#viewport-deadlines) cover off-view sources in JavaScript and [headless native playback](sdk/native/#spatial-playback). The [native media reader](sdk/native/#opening-distributed-files) and browser now open identical PP01 packages offline for layered and panoramic scenes. The decoded-only build remains available. [PR01](sdk/media/PR01.md) now transfers named holds, camera and sample between disconnected hosts with matching pixels, events and wake deadlines. [Indexed QFP playback](sdk/native/#indexed-playback) now shares the Blood compositor and bounded transport reader across native and headless Wasm. Small indexed views now project palette, displacement and sprite samples directly. Native and headless Wasm share tile-aware wake queries. LF01 rates reach browser discovery and palette evaluation. [Compact views](sdk/native/#compact-indexed-views) now share the index and reserve storage by output area. Measurements cover peak RSS, Wasm growth and switching between displays. LIFT deadlines now follow off-view source dependencies and skip held shifts. Packed Wasm opening now stages QFP2 in 64 KiB of index space and releases the compact host payload. The [indexed specification](sdk/media/QFP.md) and standalone replay checks now cover off-camera reads and distant seeks. [Linux opening measurements](sdk/#peak-memory-during-opening) now separate process high-water growth from indexed Wasm capacity. [Single-pass indexed gzip](sdk/#streaming-indexed-gzip-in-chromium) now feeds the Blood CPU reader directly with measured Chromium opening peaks. [The WebGL host](sdk/#indexed-webgl-recovery) shares the resident Blood program with CPU fallback through offline context restoration. [Native gzip opening](sdk/native/#native-gzip-opening) now streams indexed blocks into scene storage and compares saved Wasm requests byte for byte. [Linux ARM64 replay](sdk/native/#arm64-replay) now runs the same shared library contract under QEMU. [Allocation pressure](sdk/native/#playback-under-memory-pressure) covers opening, resizing and wake recovery on x86-64. The [relocatable native SDK](sdk/native/#install-the-native-sdk) now replays browser requests from extracted files in C and C++ clients. [Standalone Linux playback](sdk/native/#standalone-linux-playback) now runs the same x86-64 reader in an empty root and a disconnected Linux guest. The [ARM64 distribution](sdk/native/#arm64-distribution) now replays the same ten requests as x86-64 from extracted packages and an isolated guest. [Continuous native playback](sdk/native/USING.md#resume-playback) now resumes a saved browser camera with its phase holds, reuses the decoded scene and skips work through unchanged samples. The [offline reader](sdk/#offline-reader) now packages one browser file with optional media and PR01, and restores native-compatible positions without a server. It edits world crops, output dimensions and individual phase holds during playback. Native checks cover all five profiles at the final sample. The [device check](sdk/#checking-playback-on-a-device) exports a replayable report and checks browser scheduling against unconditional SDK draws and fresh native processes. The [PN01 rasterizer](sdk/panorama/#reusing-fixed-spans) now reuses bounded fixed spans. Firefox overview p95 was 26 ms in two runs. The [nested alpha path](sdk/panorama/#nested-transparent-spans) reduced ultrawide median draw time across six paired runs in JS and Blood. Tail latency still exceeded 41.67 ms under load. Headless Firefox ultrawide submission reached 139 ms p95. The [parallel PN01 host](sdk/panorama/#parallel-browser-playback) now measures drawing, worker completion and canvas submission separately. The [weighted split](sdk/panorama/#balancing-worker-load) improved both overview and concentrated-strip medians on both browsers. Four-worker p95 reached 13.2 ms in Chromium and 22 ms in Firefox in one paired run. The [cadence study](sdk/panorama/#submission-deadlines-and-cpu-cost) now measures browser CPU and sample deadlines with one and four logical CPUs. Worker count trades submission latency against CPU cost. [Adaptive PN01 playback](sdk/panorama/#adaptive-browser-playback) now selects direct or two-worker submission with fixed overrides. [Output resolution](sdk/panorama/#adaptive-output-resolution) can now respond to missed sample deadlines. Chromium and Firefox measurements cover uninterrupted CPU restriction and recovery. The [offline timed check](sdk/#measuring-real-time-playback-offline) now distinguishes held samples, overdue slots and late draws with native replay of selected frames. The offline reader now measures up to five minutes. [Packed traces](sdk/#timed-report-encoding) preserve all 300,000 draw records at the maximum supported rate within the 8 MiB report limit. A two-minute Chromium run matched 31 native witnesses. The web component preserves visual deadlines across pause and resume. [Embedded saved views](sdk/#transfer-a-view-between-a-website-and-native-playback) carry a camera, exact sample and clock holds between static sites, offline readers and native playback. [SP01 request replay](sdk/spatial/#replay-an-embedded-view) now carries default-lighting views between WebGL2 and GLES3. The [single-file spatial reader](sdk/#offline-spatial-playback) now carries both trusted extensions offline with sampled GLES comparison. The [portable playback check](sdk/#portable-playback-check) now carries native reference frames for five formats in one HTML file. Chromium and Firefox matched all 20 views. Next, run this file on a physical mobile browser and measure sustained resolution stability on physical displays. Physical presentation remains open. Bring saved-view playback to a physical mobile host and measure presentation timing, wakeups and resident memory on the same sequences. Physical device measurements and third-party replay remain open. [Camera transfer](studio/reveal/#carry-a-camera-into-a-revision) now carries PR01 holds and framing through translated layers in the offline editor.
2. **Artist-directed editing.** The [revision editor](studio/reveal/#carry-a-camera-into-a-revision) separates authored links, inferred matches and ambiguous candidates. Its history preserves both views and requests. [Brush transfer](studio/reveal/#carry-brush-work-to-a-moved-mask) now follows translated masks and poses, resolves conflicting returns offline, preserves undo and checks the corrected portable view against native output. [Registered crops](studio/reveal/#register-a-crop) support two journals from one fork, explicit decisions for clipped marks and expansion constrained by the complete pose path. [Visibility review](studio/reveal/#inspect-a-transferred-mark-during-playback) now follows each changed pixel across pose and occlusion boundaries and exports both crops for native replay. [Fleeting mark search](studio/reveal/#find-fleeting-marks) now groups up to 16,384 changed cells by exact visibility intervals using Blood batches. Fixed-camera review separates off-camera marks from losses between output pixel centres and exports both views for native replay.
3. **Independent conformance.** The [standalone replay corpus](sdk/independent/#portable-conformance-corpus) covers layered PP01 and PR01 with relocated clocks and host visibility changes. Keep unconditional pixels and events as the oracle for sampled deadline checks. Indexed replay adds 42 saved views and nine full-frame checks. PN01 replay adds 397 views including off-camera reflections and the maximum sample. The [standalone playback checker](sdk/independent/#offline-playback-reports) now replays browser reports for all five CPU formats and checks every sample covered by a timed hold on demand. The offline kit matches 20 native frames and event lists against Python before packaging. Next, record reproduction by an unrelated host using the specifications and portable corpora. Keep external validation distinct from project-local agreement.
4. **Compiler and transport.** Continue source-independent temporal decomposition, contact tracking and bounded progressive media. The [progressive compiler](sdk/#progressive-layered-playback) now reuses a moving base for exact LFR1 upgrades, with full-file fallback and native replay. [Cold and warm starts](sdk/PROGRESSIVE.md) now cover interrupted HTTP transfers, exact native replay and peak renderer memory. [Worker reconstruction](sdk/PROGRESSIVE.md#worker-reconstruction) now reduces the large cold fixture’s longest submission gap while adding startup cost on small editions. The [upgrade profile](sdk/PROGRESSIVE.md#upgrade-stages) identified duplicate media reads. The loader now reuses the verified DATA checksum. Native and browser readers share [Blood layer inspection](sdk/PROGRESSIVE.md#blood-layer-inspection). Next, isolate the remaining warm submission gaps under CPU restriction and compare retained memory across multiple layered views. Use licensed clips only where a specific compiler behaviour needs a real input.

## Where the raindrop lands

These earlier studies supply regression cases. Use an artwork only when it directly tests new functionality. Defer art refinement and standalone edition work.

1. Reduce redraw work from old and new ink coverage. Compare the [Blood cell path](sdk/tiles/README.md#retained-surfaces) with full frames and rectangles, including destination copies, upload calls and energy. Keep dense drawing available for the hearth. The [display-sized GPU surface](sdk/tiles/README.md#fit-the-gpu-surface-to-the-painting) reduces output writes. Both GPU modes release the hidden fallback bitmap. Measure peak memory through context recovery and thin detail loss at smaller sizes next. The [paired board measurements](sdk/study/POWER.md) cover offscreen drawing and hardware decode. Compare presented frames next, with isolated background load, device power and matched visual quality.
2. Carry the [moving base and atomic UHD switch](sdk/tiles/PROGRESSIVE.md) onto physical devices. Interrupt at every boundary, then reconnect at a different instant. A late traveller should arrive with the right lamp, shadow and reflection. Measure transfer and motion at five seconds on a cold phone.
3. The [technical video matrix](sdk/study/MINUTE.md#complete-technical-matrix) covers all twelve renditions. Match perceived quality on the same cut using the blind comparisons. Carry both the native-vs-conversion control and identical pairs through independent review. Run the [ultrawide comparison](ULTRAWIDE.md) through hardware decode and measure the device. Publish early exits as well as an evening of cached playback.
4. Carry [The Last Coal](studio/ember/evening/) through a full evening on physical displays. The local three-hour edition opens from a fresh process at a chosen sample and costs 12.21 MB including its player. The editable edition now separates fuel age, fragment descent, ember light, wall bounce and sparks, and reopens saved settings natively from static media. [Individual logs](studio/ember/evening/#follow-a-falling-ember) now cast light from their landing positions. Single-log edits submit 20–22% of the picture and match fresh native draws. The frame copy now follows those bounds and the padded field covers 27–31%. Median edit times fell from 42–52 ms to 30–40 ms in Node. Measure pointer-to-presentation latency during continuous slider changes. Compare moving highlights through the fall against a finer light grid and inspect the flame edges at native scale. [Waymarks](studio/trail/controls/) now ties each rain lamp to its spill and lets the walkers wait through a change in rainfall. The retained player now handles edits across tile boundaries and a fresh native process reopens the browser bookmark. Heavy rain still submits 93% of the picture in the local four-level run. The [packed WebGL2 path](sdk/tiles/#packed-webgl2-updates) averages 3.27 MB per rain frame and restores offline edits. SwiftShader ran slower. [Resident geometry](sdk/tiles/#resident-span-rendering) now matches the two UHD controls in local checks. The [compact layout](sdk/tiles/#compact-resident-geometry) keeps palette identity while caching static ink. Measure physical presentation, repeated cold starts and power against packed Blood and Canvas on integrated and discrete graphics. Test when a smaller GPU budget should prefer a lower-resolution edition. The [named bookmark adapters](sdk/bindings/) handle clock reordering, explicit splits and retirement in fixtures. Both editors preview transfers. The native tools reopen the same named links. All eight independent rain selections matched at a held walk sample. Follow a revision made by another artist, including a changed clock period and a retired lamp. Show the previous and proposed settings side by side before applying a lossy change.

Stage delivery around a complete moving base. The [ultrawide challenge](ULTRAWIDE.md) measures early exits, optional detail, energy and artistic preference alongside total bytes.

Follow the [embedding milestones](LIVING-IMAGE.md#embedding-delivery) alongside the quarterly work. Start each feature with a saved request an unrelated host can reproduce. Carry the [lake house, inhabited town, Listening Room and editable harbour](LIVING-IMAGE.md#works-to-make) through authoring, distribution and independent reopening.

Direction as of 29 December 2026 · [Feature roadmap](ROADMAP.md) · [Engineering direction](DIRECTION.md)

**Give artists a painting they can keep directing after it is drawn.** Imagine stopping a wave against the quay, turning the light towards evening and moving the camera just far enough to see a reader behind a branch. A reflection follows the reader's lamp. Snow stays on the branch. The artist can change any one of these relationships and play the result on a desktop or in a browser.

That scene illustrates the ambition. Another painting may show us a better way to get there.

## How we pursue a direction

Build the best usable version of the feature we are working on. Put it in the hands of the person who will use it, follow their work through the awkward parts, and improve the result while the context is fresh. Research can change the method, the scope and even our idea of the feature. A promising result is a reason to carry it into the product.

For example, while adding snowfall we may discover that a branch needs its own local surface. Let the artist paint snow onto that surface and watch it move with the branch. If that same attachment also solves moss, fruit and lanterns, expose the shared control where it helps the artist. Leave room for the next painting to teach us what else belongs there.

Keep going while the work looks productive and serves the artistic or engineering goals. When an approach stalls, preserve what works and change the approach. If the direction itself loses its purpose, record what we learned and where the useful pieces live. Measurements guide that judgement. The playback contract still protects saved work, valid inputs and reproducible output.

## Who owns what

**Phasepaint** gives artists control over materials, motion, lighting, composition and delivery. Keep expensive generation and model inference in the offline tools. Let an artist inspect and revise the result in Rillpaint or familiar image tools.

**Lifeblood** evaluates the painting in a small shared Blood runtime. Keep exact phase arithmetic, pose choice, ink lookup, composition and event membership consistent across native and WebAssembly builds. Hosts handle clocks, device signals, local history and display output.

## Delivery sequence

These are overlapping priorities for the coming year. The order follows the dependencies we see today. Move work forward when a painting needs it, and revisit earlier features as new uses emerge. The [feature roadmap](ROADMAP.md) describes the work in more detail.

### Q1 · Let the host supply the phases

Carry the [portable draw request](MEDIA.md#one-rendering-contract) through Blood, a C-compatible caller and Wasm. Save a view with its resolved controls and replay it out of order across hosts. Include boundary poses and resource errors in the conformance fixtures.

An artist can pin the tide, move the sun and scrub the glitter on the water. A performer can drive a branch with a gesture, save a take locally and replay it over another background. Show the source of each input, its current value and what will change next. Make it easy to return to live control without a jump.

Bring the [scene editor's named phases](experiments/living/phases.mjs) to the [compiled player](experiments/living/lifeblood/program.mjs). Let the existing sample API and a new supplied-input API share the evaluator. Bind names to stable clock slots and the correct program revision. Keep smoothing in the driver and record the actual values supplied. Retain the old pack readers.

Carry this through to usable controls for transparent and full-scene playback, device loss, pause, recovery and replay. Measure response from the input to the visible frame. A canvas write accounts for only part of that delay.

### Q2 · Direct weather, material and light together

Export one [declarative painting](MEDIA.md#capabilities-and-trust) and let two viewers choose different local light and rain from the same bytes. Show the artist which controls remain editable on each host and which are fixed in the poster and video.

An artist opens a PNG, corrects the depth of a stone arch, paints shelter under it and watches rain pass through the opening. The same edit should make sense in the reflection. The artist can save the project, reopen it and revise the arch without losing hand-painted corrections elsewhere.

Build on the [editable maps](studio/maps/). Let users see which surfaces own a pixel, where motion originates and which other effects depend on it. Bring generated maps into the normal editing workflow with selective regeneration, undo and a preview of the affected area. Give artists control over light arrival, wetness, emission and colour cycling as separate properties.

Use [high-precision lighting](studio/maps/COLOUR.md) to carry the look from the working palette to the display. Start from the colours the artist cares about, including highlights and dark-room detail. Keep a dependable SDR rendition alongside wider-gamut and HDR output as support develops. Show which output the host actually negotiated.

### Q3 · Move through the painting

Drive The Night Mail and a paged painting with the same [recorded camera route](MEDIA.md#playback-and-hosting-benchmark). Account for the full player, navigation traffic, abandoned work, retained surfaces and time to the correct view. Preserve each renderer’s own detail and sampling rules.

Let the viewer lean past a branch or zoom from a whole landscape into an inhabited window. Give the artist a view of the paint that camera movement can expose. Keep shadows, reflected light and attached details coherent as the viewpoint changes.

Use [layered surfaces and selective geometry](studio/maps/DEPTH.md) to preserve hand-drawn silhouettes. A flat sign may need only a depth assignment. A turning lantern may benefit from painted side panels on a small mesh. Preserve a portable view of the composition for simpler hosts.

Carry this into the Orchard and Night Mail. Stream visible tiles with enough surrounding paint for movement. Redraw areas revealed by departing objects as well as arriving ones. Keep performance visible in the player, with separate measurements for drawing, upload, presentation and missed frames.

### Q4 · Deliver long-form works across hosts

Carry the [studio export](MEDIA.md#from-studio-to-viewer) through a shared web player, isolated embed and offline collection. Compare cold visits, second paintings, ten simultaneous views and disconnected restart. Record mobile energy against hardware video separately from workstation board power.

An author can turn a recurring scene into a work that develops over hours or seasons. They can mix painted regions and source footage, revise the timing of one subject, jump to a future event and deliver the work without baking every possible frame.

Bring [regional motion compilation](experiments/signals/), [direct seeking](experiments/directions/event-seek.mjs) and long-running event delivery into the same workflow. Preserve editable source, carry timing and feature information into the bundle, and explain any differences a target host will show. Support dependable switching, offline reopen and recovery from damaged or interrupted loads.

Follow the work into wallpaper, dashboards, installations, game backgrounds, teaching figures and lightweight web embeds. Give each host the controls its users need. For example, a wall display should recover gracefully after sleep, while a game needs predictable pause, scene changes and event ownership.

## Implementation queue

The [integrated workshop](studio/WORKSHOP.md) exercises the path from an edit to both players. Follow the remaining gaps in the [feature evidence](ROADMAP.md#where-to-work-today).

- **Independent control and replay.** The [native evaluator](blood-native/life/) and [Wasm ABI](experiments/living/lifeblood/abi.blood) now accept the same inputs. Measure the path from performer motion to physical display, including interruption and return to live control.
- **Editable surface relationships.** Keep coverage, depth and colour-pattern anchors attached to their owners. Show the effect of a change at the seam, during a crossing and in the full picture. Use [independent dimensions](studio/maps/DIMENSIONS.md) to share only the relationships that actually matter.
- **An independently authored painting.** Work with an artist adding a new painting to the existing collection. Follow creation, correction, export, playback and later revision. Fix the points where they have to understand player internals or ask for an undocumented workaround.

## Directions opened by the December builds

Use the [evolution record](EVOLUTION.md) to follow the twelve working paths, see where the evidence ends and choose the next revision of each. Three connections now look particularly useful.

1. Make a saved pixel inspection travel with an edit. Show whether an observed crossing can play under the chosen clock schedule, then use its first affected region to limit rebuilding, review and transfer.
2. Make camera and motion loading one decision. Predict the next view from the controls, fetch the surface and pose groups together, and let the last complete frame survive a change of direction. Carry the retained Blood viewport into a desktop surface with a bounded texture budget.
3. Keep the scene separate from a visitor's choices. Let a performer carry a take and a viewer carry a small journal across compatible editions. Show the artist which clock, surface or lamp a revision would disconnect and give them a chance to repair it.

## Current baseline

The [Blood compiler](blood-native/life/) accepts v2 scenes and verified collections. Native and Wasm readers accept sample numbers or exact phase vectors. The [scene editor](experiments/living/) binds named clocks to these positional inputs, records takes and traces pixel ownership. The [change report](experiments/applications/change/) covers 215,076 matching samples and 12,220 independent phase cells from four paintings.

Artists can [rig a figure](experiments/living/rig/), [direct a layered camera](studio/spatial/), [grade material lighting](studio/light/), [retime a recurring shot](experiments/signals/) and [ship an offline collection](experiments/applications/collection/). The [artist archive](experiments/applications/collection/) preserves scenes, bindings, rigs and takes across recovery. Preserve the editable [surface maps](studio/maps/) and camera backing when a layer changes, bind lighting to its moving parts, and explain which output choices bake those controls into SDR. The portable LFB1 program still delivers opaque SDR pixels. Wide-gamut and high-precision exports need review on calibrated displays.

The [Orchard](experiments/tidebook/) and [Night Mail](experiments/giga/) use separate shaders. Their virtual canvases exceed the portable compiler's 1720 × 720 limit. The [application results](experiments/applications/) document software behaviour. The [validation record](assurance/VALIDATION.md) separates compositor timing on attached outputs and measured graphics-board power from optical response, physical matrix drift and participant feedback.

Reproduce the current compiler and reader checks from the repository root with Nix and Node 24.

```sh
player="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
PLAYER="$player" node --test --test-isolation=none \
  experiments/living/phase-render.test.mjs \
  experiments/living/blood-compiler.test.mjs \
  experiments/living/lifeblood/program.test.mjs
python3 blood-native/negative.py "$player"
```

## Where the December workshop leads

The [twelve paths](EVOLUTION.md) pair working features with questions
raised by their results. Carry them forward through connected authoring tasks.

- **Recover a performance.** Follow the same crossing through a moved object, a changed clock and a retake. Let the artist see where timing changes affect unrelated gestures.
- **Direct what the viewer cannot see yet.** Use hidden joint alternatives to guide pin placement. Carry surface edits around a moving bank and prefetch the revealed paint together with its motion.
- **Keep an edition editable.** Carry the chosen common ancestor and unresolved brush marks through archive recovery and explain what a returning visitor would inherit after multiple changes.
- **Measure the delivered painting.** Combine the selected ink and its surrounding scene in the display record. Account for repeated fetches, upload preparation and presentation when following a real camera route.

Keep footage and transport in parallel. [Shared paths](experiments/signals/falls_share.md)
helped connected edges after fitting but shortened the cycle. [Localized strips](experiments/signals/falls_contact.md) recovered
the longer cycle. Follow the crest itself when the contact moves.
Check whether the shifted boundary draws more attention than the original. Track the cost of the resulting edits in the [delivery report](blood-native/transport/COSTS.md).

## Rain and fire follow-through

[After the Rain](studio/trail/) reached 3,600 walking poses and 24 clocks in a complete one-minute UHD painting. [The Cobalt Hour](studio/ember/) uses the same tiled host with five clocks. Validate the following against the same source motion and arbitrary direct seeks.

1. [PT01 gallery memory](sdk/tiles/GALLERY.md) now measures background tabs, cancellation and repeated visits. Explicit worker retirement reduced residual process memory after three closes. The [reading editions](sdk/tiles/#reading-editions-for-inline-playback) sample the full minute into smaller programs. Measure cold navigation, repeated scrolling and decode energy on real mobile displays. Keep pause, reduced motion and offline use independent of gallery policy.
2. [Whole-print playback](sdk/limits/#a-whole-print-on-one-clock) matched native output across both works. Clocked sparse delivery costs considerably more bytes than LFD1. Feed the cached sparse player directly from delta-coded transport, avoiding simultaneous expanded and sparse copies. Compare first draw, playback and reader-visible stalls.
3. [Water direction](studio/current/) now rebinds brush edits after a source recut, with attribution, undo and export. Transfer currently assumes the same camera. Use tracked correspondences to show where a moved bank would take each stroke, preserve hand adjustments and make uncertainty visible before applying the transfer.
4. [Feathering the bank](experiments/signals/falls_bank.md) lowered severe joined sides from 28 to zero on the reference replay, 26 to two on an alternate seed and 28 to eight with variation off. It increased local colour error. Inspect other banks and unseen schedules before changing the default. [Navigation](blood-native/transport/COSTS.md) now distinguishes free browsing from guided tours across three held-out paths. Compare measured request latency with the offline selector's assumed request cost on constrained connections.
