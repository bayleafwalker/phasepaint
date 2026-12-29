# Phasepaint and Lifeblood · the next twelve months

Planning baseline, 29 December 2026. The four quarters below are proposed work in dependency order. The [first roadmap](ROADMAP.md) remains the acceptance checklist for the original twelve experiments. [Product direction](DIRECTION.md) explains the design constraints.

**The next release should let an independent artist deliver a third painting to two unchanged players.** The artist should be able to stop the tide, move the sun, replay a performance and revise one moving part without repainting the scene. The same saved inputs should give the same pixels on Wayland and in the browser.

## Two responsibilities

**Phasepaint** owns the artist's workflow, the editable scene, the offline compiler tools, visual review and delivery to hosts. Rillpaint is a candidate editor for this workflow. A host owns the clock, input devices, persistence, presentation and accessibility. An artist can always inspect and replace a generated mask or path.

**Lifeblood** owns a small, bounded Blood implementation of the playback rules shared by native and WebAssembly builds. The target interface accepts a validated program and a position for each clock. Its outputs are pixels and active event IDs. The Blood compiler can do expensive work ahead of time. Keep device access, model inference, file journals and host scheduling outside the pixel loop.

A proposed runtime operation earns its place when two different paintings need it, existing primitives have a measured shortcoming, and both readers can reject malformed data and agree with a simple independent implementation. Until then, try a compiler transformation or a host adapter.

## Where the evidence ends

| Working today | Question for the next release |
| --- | --- |
| The [Blood compiler](blood-native/life/) reads v2 scenes and verified collections. The [LFB1 reader](experiments/living/lifeblood/program.mjs) draws and queries events by sample. | Can a host override one phase after loading, without recompilation or drift in the other clocks? |
| The [change report](experiments/applications/change/) compares 192,612 samples across two small scenes, native Blood, Wasm and a JS reference. | Do the same rules hold at arbitrary phase combinations, across interrupted delivery, and on an unfamiliar painting? |
| [The Orchard](experiments/tidebook/) and [The Night Mail](experiments/giga/) explore deep zoom with separate shaders. The current Blood compiler accepts up to 1720 × 720. | Which parts of a large scene can use portable layers, and what must remain a separately reviewed shader? |
| The [offline studio](studio/) produces editable proposals. The [adaptive converter](experiments/signals/) can choose different representations by region. | Does either reduce work on unseen material after correction, encoding, seeking and review? |
| [Seven application pilots](experiments/applications/) have software fixtures. | Which hosts do people return to? Hardware power, physical clock drift and demand require separate measurements. |

## Sequence and release decisions

### Q1 · Let the host supply the phases

**Lifeblood.** Split sampling from evaluation. Start with a test-only adapter over the existing programs. Make the current sample entry point derive phases and call the same evaluator. Expose a second entry point for supplied phases once both routes agree. Keep the existing sample API and old pack readers usable.

- Bind stable source clock names to validated program slots at compile time. Try a companion map bound to the program digest first. Reject stale bindings, duplicate or missing names and unexpected slots before drawing. Never infer a name from a layer's position.
- At the playback boundary use reduced integer ratios in [0,1), with positive denominator and checked arithmetic. Quantise external measurements in the driver and record the actual ratio supplied. Keep the existing exact-export rejection for unrepresentable moduli. Offer approximation only as an explicit export profile with per-clock speed error.
- Define held pose selection as `floor(numerator × pose_count / denominator)`. Evaluate half-open event intervals, including wraps, from the same input snapshot. Reject equal endpoints, as the [scene validator](experiments/living/validate.mjs) does. A bad input must leave the last frame and journal intact.
- Separate active events from delivery. Scrubbing queries membership without appending history. A live driver declares whether it samples membership or traverses boundaries. Test backward seeks, pauses, time jumps, stale callbacks, retries, torn journals and scene changes. Set a bound on catch-up work and report when it is exceeded.

**Phasepaint.** Add a clock inspector with source, current ratio, held pose, next boundary and export error. Let a user pin one input, scrub another and resume without a jump. Record the input vector, program digest and layout for repeatable playback. A recording of signals can still expose identifying information. Make recording opt-in and local.

**Exit test.** On North Mole and Reed Light, replay both full 144 Hz loops through the old API and the new supplied-phase route. Compare every pixel and active ID with the independent reference. Add off-grid poses, wrapped intervals, 12/60/144 Hz profiles and a 160/351-second turn. Exhaust small input products. Label larger sampled checks as samples. Keep separate results for single-frame properties and transitions under each driver.

### Q2 · Deliver a third painting from a clean checkout

**Phasepaint.** Give an independent author the documented tools and a new original plate. Request a moving subject crossing an occluder, a changing sky reflected in water, an articulated contact and one observable event. Supply a typed minimal example, precise compiler diagnostics and a review sheet showing the first differing pixel, layer, clock and phase. Include readable text for the current state and keyboard access to pause and seek.

**Lifeblood.** Validate one selected collection entry before switching. Prepare it separately, replace the current scene only on success, and keep the previous scene usable on failure. Specify clock reset versus preservation, event identity and ownership of returned buffers. Test a malformed second entry, repeated switching, low memory and cold offline startup.

**Exit test.** From a clean offline environment with prerequisites installed, create, save, reopen, compile, switch on both hosts and edit one layer. Require unchanged player, build logic and acceptance harness. Compare decoded program bytes on rebuild, plus pixels outside the edited region. Record every manual workaround and correction minute. A required player patch sends the missing capability back to design.

### Q3 · Scale the viewport and compile long-form motion

**Phasepaint.** Extract a small, self-contained Orchard study with a window, branches, water and a reflection. Preserve occlusion and shared motion through pan, zoom, weather and time reversal. Compare a baked plate, indexed tiles with independent seek points, and the original shader at the same camera and instant. Keep the complete shader experience available.

**Lifeblood.** First measure a full redraw. Then compare sparse spans, dirty tiles and dense draws including exposed pixels, overdraw and upload. Track dependencies across reflections, masks and overlapping layers. Try sleeping until the next visible change on held content. External inputs, resize and clock changes must wake it immediately. Treat [boundary seeking](experiments/directions/event-seek.mjs) as a fixed-profile prototype.

**Exit test.** Require byte-identical overlapping crops for the same portable scene, bounded memory as virtual area grows, and correct recovery after a jump, cancellation or eviction. Benchmark idle, a single moving object, dense weather and random motion at 3440 × 1440 and 144 Hz on named hardware. The presentation interval is 6.94 ms. Report missed frames, p50/p95/p99, CPU submission, GPU completion, presentation, cold load, peak memory and bytes transferred separately. A faster submit alone does not establish a faster frame. Retain the simplest path when repeated runs disagree.

### Q4 · Prove the workflow outside the lab

Ship a candidate collection with editable sources, compiler and reader versions, hashes, supported features, resource limits, regeneration commands and a bounded review report. Run compatibility checks on old QFP packs and LFB1 programs. Demonstrate a restore from a clean install. Recheck the third painting with an author who did not implement the tools.

Prioritise the wallpaper and dashboard pilot using its [predeclared return-use criterion](experiments/applications/hosts/). Test two physical displays on separate clocks against a filmed reference if hardware is available. Repeat the authoring tasks with unseen briefs, equal time budgets and blind human judgements. Keep SVG, teaching and game integrations at pilot scope until a real use case changes a decision.

**Release decision.** Publish the supported subset and its limits. Keep experiments separate if they require scene-specific player edits, lack a reproducible failure test or introduce an unbounded allocation. Never infer power savings from idle CPU, perceived novelty from a clock period, or flash safety from a change count.

## Research worth pursuing

Each row names a discriminating experiment. Run the cheapest control first and record negative results alongside successful ones.

| Priority and idea | First comparison | Decision rule |
| --- | --- | --- |
| 1 · Light arriving at different times | Split equal noon colours by their light histories. Blend keyed day or weather palettes before fast cycling. Compare noon-only grouping, whole-day clustering and hand-painted arrival paths on a wall and its reflection. | Retain the painted hour and improve twilight without seams. Prefer a bank-level operation if it avoids another clock lookup per pixel. |
| 2 · Compile motion per region | On the same authorised clip compare still, exact dictionary, phase cycles, low rank, translation and a residual. Include an occlusion, a cut, noise and a locked camera. Charge for masks, boundaries and indexes. | Minimise actual delivered bytes subject to declared image, motion, seek and decode limits. Allow a region or the whole clip to fall back to ordinary video. |
| 3 · Motion shared across objects | Fit a small graph connecting branches, attached fruit, cast shadows and mirrored features. Compare independent tracks, constrained joints and a compact learned residual on withheld motions. | Accept only if contact and reflection errors fall without extra manual repair. Export editable integer poses. Reject drift on reversal or wrap. |
| 4 · Phase from texture | Compare Fourier phase, local directional bands and painted edge stencils on clouds, water and hard silhouettes. Measure apparent travel, detail loss and flicker at fit and native zoom. | Keep the simplest method that preserves structure. Faster travel means a shallower spatial phase slope at fixed clock speed. Reject softening on crisp edges. |
| 5 · Long-form variation with direct seek | Derive rare visits from a stable scene seed, track and date. Compare direct lookup with sequential replay across midnight, time-zone changes and large jumps. Separate visitor history from public time. | Require identical replay from the same inputs and bounded work per seek. Measure near-repetition with viewers before making perceptual claims. |
| 6 · Cheaper delivery | Compare independent gzip packs with shared dictionaries, delta spans and seekable Zstandard groups on related and unrelated scenes. Include the reader, index and cold decode cost. | Keep gzip as the default until another option wins on representative collections within a stated memory and seek budget. |
| 7 · Better agent feedback | Compare typed diagnostics and frames against diagnostics alone, then against an offline model ranking suspect crops. Include broken overlaps, frozen limbs, phase seams and correct unusual accents. | Count accepted unseen tasks, false alarms, missed defects, repair time and regressions. Train only on explicitly cleared material, split by artwork and keep inference optional. |

## What stays experimental

- **Live performance.** Use a transparent avatar and a landscape as two presentations of the same recorded inputs. Compare the rendered frames under the same layout, test device denial and loss of focus, and measure signal arrival to visible output. A canvas write measures only part of that delay.
- **Long-form media.** Start with a locked composition, recurring movement and a few independent light changes. Compare a phase program with a short loop and a conventional video at matched viewing quality. Report the duration where total storage breaks even, random-seek cost and the time an artist spends removing errors. Keep audio on a separate host timeline.
- **Assurance.** Model the prepare, switch, abort and journal state transitions before extending persistence. Explore interleavings with cancellation, concurrent delivery and restart. Replay counterexamples in the real hosts. Keep model invariants, exhaustive finite checks and observed runtime traces separate in the report.

## First implementation queue

1. **Write the oracle cases first.** Extend [phase tests](experiments/living/phase-render.test.mjs) with clock permutations, exact boundary neighbours and invalid ratios. Save expected pixels and events before changing Blood. Force a one-step error and verify the first divergence is reported.
2. **Add the second evaluation route.** Work in [native Blood](blood-native/life/) and the [Wasm ABI](experiments/living/lifeblood/abi.blood). Exercise a frozen tide with changing daylight and a freely scrubbed tide with frozen daylight. Confirm that converting a sample to phases requires no allocation per pixel.
3. **Connect one live input.** Extend the [scene lab](experiments/living/) with a recorded slider trace, seek and replay. Run it at two host refresh rates against the same recorded inputs. Keep smoothing outside the evaluator.
4. **Open the independent author trial.** Freeze the harness and record the first point where the author needs undocumented help. Use that result to choose the next compiler or editor change.

Run the existing baseline from the repository root with Nix and Node 24. These checks cover today's reader and compiler. The proposed phase-vector route needs new tests.

```sh
player="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
PLAYER="$player" node --test --test-isolation=none \
  experiments/living/phase-render.test.mjs \
  experiments/living/blood-compiler.test.mjs \
  experiments/living/lifeblood/program.test.mjs
python3 blood-native/negative.py "$player"
```

For each trial retain the source revision, fixture rights, exact inputs, host and tool versions, comparison method, observed failures, cost and decision. Tie every claim to its tested scope. The next roadmap review follows the first independent author session.
