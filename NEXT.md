# Phasepaint · the year ahead

Direction as of 1 January 2027 · [Architecture](ARCHITECTURE.md) · [Feature roadmap](ROADMAP.md) · [Engineering direction](DIRECTION.md)

**Give artists a painting they can keep directing after it is drawn.** Imagine stopping a wave against the quay, turning the light towards evening and moving the camera just far enough to see a reader behind a branch. A reflection follows the reader's lamp. Snow stays on the branch. The artist can change any one of these relationships and play the result on a desktop or in a browser.

That scene illustrates the ambition. Another painting may show us a better way to get there.

## How we pursue a direction

Build the best usable version of the feature we are working on. Put it in the hands of the person who will use it, follow their work through the awkward parts, and improve the result while the context is fresh. Research can change the method, the scope and even our idea of the feature. A promising result is a reason to carry it into the product.

For example, while adding snowfall we may discover that a branch needs its own local surface. Let the artist paint snow onto that surface and watch it move with the branch. If that same attachment also solves moss, fruit and lanterns, expose the shared control where it helps the artist. Leave room for the next painting to teach us what else belongs there.

Keep going while the work looks productive and serves the artistic or engineering goals. When an approach stalls, preserve what works and change the approach. If the direction itself loses its purpose, record what we learned and where the useful pieces live. Measurements guide that judgement. The playback contract still protects saved work, valid inputs and reproducible output.

## Who owns what

**Phasepaint** is the interactive visual medium. A person embedding a living diagram uses it just as much as the artist who made the scene. See the [terms for works, performances and editions](ARCHITECTURE.md#what-do-you-make).

**Phasepaint Studio** brings the scene editor, maps, lighting and performance tools together. Keep expensive generation and model inference offline. Let artists inspect and revise individual maps in [Rillpaint](https://github.com/bayleafwalker/rillpaint) or a familiar image editor.

**Phasepaint Player** opens a work. **Phasepaint Present** carries it through slides and figures. The [Phasepaint SDK](EMBED.md) covers the interfaces for other hosts. Each host controls time, input devices, delivery of events, local history and display output.

**Phaseblood** validates playback data, manages rendering resources and composes pixels. Its **Lifeblood** core resolves exact turns, chooses held poses and tests event membership. Both ship together in the native and WebAssembly builds. [Follow one frame](ARCHITECTURE.md#one-frame-of-last-ferry) to see how changing an ink can affect the picture without moving any clock.

## Delivery sequence

These are overlapping priorities for the coming year. The order follows the dependencies we see today. Move work forward when a painting needs it, and revisit earlier features as new uses emerge. The [feature roadmap](ROADMAP.md) describes the work in more detail.

### Q1 · Let the host supply the phases

An artist can pin the tide, move the sun and scrub the glitter on the water. A performer can drive a branch with a gesture, save a take locally and replay it over another background. Show the source of each input, its current value and what will change next. Make it easy to return to live control without a jump.

The [compiled player](experiments/living/lifeblood/program.mjs) already accepts samples and supplied turns. Carry the [scene editor's named phases](experiments/living/phases.mjs) through export, revision and replay. Bind names to clock slots and the correct program revision. Surface a stale binding before a gesture moves the wrong layer. Keep smoothing in the driver and record the actual values supplied.

Carry this through to usable controls for transparent and full-scene playback, device loss, pause, recovery and replay. Measure response from the input to the visible frame. A canvas write accounts for only part of that delay.

### Q2 · Direct weather, material and light together

An artist opens a PNG, corrects the depth of a stone arch, paints shelter under it and watches rain pass through the opening. The same edit should make sense in the reflection. The artist can save the project, reopen it and revise the arch without losing hand-painted corrections elsewhere.

Build on the [editable maps](studio/maps/). Let users see which surfaces own a pixel, where motion originates and which other effects depend on it. Bring generated maps into the normal editing workflow with selective regeneration, undo and a preview of the affected area. Give artists control over light arrival, wetness, emission and colour cycling as separate properties.

Use [high-precision lighting](studio/maps/COLOUR.md) to carry the look from the working palette to the display. Start from the colours the artist cares about, including highlights and dark-room detail. Keep a dependable SDR rendition alongside wider-gamut and HDR output as support develops. Show which output the host actually negotiated.

### Q3 · Move through the painting

Let the viewer lean past a branch or zoom from a whole landscape into an inhabited window. Give the artist a view of the paint that camera movement can expose. Keep shadows, reflected light and attached details coherent as the viewpoint changes.

Use [layered surfaces and selective geometry](studio/maps/DEPTH.md) to preserve hand-drawn silhouettes. A flat sign may need only a depth assignment. A turning lantern may benefit from painted side panels on a small mesh. Preserve a portable view of the composition for simpler hosts.

Carry this into the Orchard and Night Mail. Stream visible tiles with enough surrounding paint for movement. Redraw areas revealed by departing objects as well as arriving ones. Keep performance visible in the player, with separate measurements for drawing, upload, presentation and missed frames.

### Q4 · Deliver long-form works across hosts

An author can turn a recurring scene into a work that develops over hours or seasons. They can mix painted regions and source footage, revise the timing of one subject, jump to a future event and deliver the work without baking every possible frame.

Bring [regional motion compilation](experiments/signals/), [direct seeking](experiments/directions/event-seek.mjs) and long-running event delivery into the same workflow. Preserve editable source, carry timing and feature information into the bundle, and explain any differences a target host will show. Support dependable switching, offline reopen and recovery from damaged or interrupted loads.

Follow the work into wallpaper, dashboards, installations, game backgrounds, teaching figures and lightweight web embeds. Give each host the controls its users need. For example, a wall display should recover gracefully after sleep, while a game needs predictable pause, scene changes and event ownership.

## Implementation queue

The [integrated workshop](studio/WORKSHOP.md) exercises the path from an edit to both players. Follow the remaining gaps in the [feature evidence](ROADMAP.md#where-to-work-today).

### Separate temporal evaluation from drawing

1. **Record the current behaviour.** The [Wasm checks](experiments/living/lifeblood/evaluation.test.mjs) compare every ferry pose with the painter after direct seeks and supplied turns. The [program tests](experiments/living/lifeblood/program.test.mjs) also cover ink changes, static layers, wrap, all 64 event bits and native pixel and membership streams. Add the native pose trace so an occluded layer cannot hide a timing error there either.
2. **Isolate Lifeblood.** [The JavaScript reader](experiments/living/lifeblood/#read-poses-without-drawing) exposes validated schedules, layer timing and `evaluate(turns)` without allocating a surface or opening a journal. The frame inspector uses the same query. Give the native code a read-only temporal interface and compare both routes with the largest sample.
3. **Keep redraw decisions in Phaseblood.** Move the previous-pose comparison in `life_choose` to the rendering side. A held layer may still need fresh ink. Compare sparse repairs with a full repaint as a foreground object leaves, then relight a held frame. Measure the effect on draw time, memory and Wasm size.
4. **Exercise the hosts.** Hold the ferry across slides in [Phasepaint Present](present/stage/), reopen it alone and replay a take in the native player. Keep existing exports, commands and pack readers working. If a comparison diverges, retain the failing program and input sequence, restore both builds from the last matching revision and replay that case before adopting the change.

### Artist workflows

- **Independent control and replay.** The [native evaluator](blood-native/life/) and [Wasm ABI](experiments/living/lifeblood/abi.blood) now accept the same inputs. Measure the path from performer motion to physical display, including interruption and return to live control.
- **Editable surface relationships.** Keep coverage, depth and colour-pattern anchors attached to their owners. Show the effect of a change at the seam, during a crossing and in the full picture. Use [independent dimensions](studio/maps/DIMENSIONS.md) to share only the relationships that actually matter.
- **An independently authored painting.** Work with an artist adding a new painting to the existing collection. Follow creation, correction, export, playback and later revision. Fix the points where they have to understand player internals or ask for an undocumented workaround.

## Current baseline

The [scene compiler written in Blood](blood-native/life/) accepts v2 scenes and verified collections. Native and Wasm readers accept sample numbers or exact phase vectors. The [scene editor](experiments/living/) binds named clocks to these positional inputs, records takes and traces pixel ownership. The [change report](experiments/applications/change/) covers 209,892 matching samples and 7,036 independent phase cells from three paintings.

Artists can [rig a figure](experiments/living/rig/), [direct a layered camera](studio/spatial/), [grade material lighting](studio/light/), [retime a recurring shot](experiments/signals/) and [ship an offline collection](experiments/applications/collection/). The [artist archive](experiments/applications/collection/) preserves scenes, bindings, rigs and takes across recovery. Preserve the editable [surface maps](studio/maps/) and camera backing when a layer changes, bind lighting to its moving parts, and explain which output choices bake those controls into SDR. The portable LFB1 program still delivers opaque SDR pixels. Wide-gamut and high-precision exports need review on calibrated displays.

The [Orchard](experiments/tidebook/) and [Night Mail](experiments/giga/) use separate shaders. Their virtual canvases exceed the portable compiler's 1720 × 720 limit. The [application results](experiments/applications/) document software behaviour. The [validation record](assurance/VALIDATION.md) separates compositor timing on attached outputs and measured graphics-board power from optical response, physical matrix drift and participant feedback.

Reproduce the current compiler and reader checks from the repository root with Nix, Node 24 and Python 3. After a shared Blood change, [rebuild the Wasm module](experiments/living/lifeblood/build.sh) from the same revision first. Without `PLAYER`, the Node suites skip native cases.

```sh
set -e
out="$(nix build .#blood --no-link --print-out-paths)"
player="$out/bin/phasepaint"
test -x "$player"
PLAYER="$player" node --test --test-isolation=none \
  experiments/living/phase-render.test.mjs \
  experiments/living/blood-compiler.test.mjs \
  experiments/living/lifeblood/program.test.mjs
python3 blood-native/negative.py "$player"
```
