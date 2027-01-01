# Phasepaint architecture

[Make a scene](studio/WORKSHOP.md) · [Play the talk](https://kotona.app/phasepaint/) · [Engineering direction](DIRECTION.md) · [Implementation queue](NEXT.md#implementation-queue)

**Phasepaint** is the family of tools for making, sharing and playing a scene. **Phaseblood** is the playback engine. Inside it, **Lifeblood** answers two questions for a given instant. Which pose does each layer hold? Which events are active?

## One frame of Last Ferry

Open [the held ferry](https://kotona.app/phasepaint/#clocks/0.288h.0.0) and let the water and wind run. Choose **Inside the talk → Inspect this frame** to read the clock positions. Return to [the windows](https://kotona.app/phasepaint/#light), pause the whole scene and switch off the cabin lights. The first gesture changes how time passes for the boat. The second can change the picture even when every clock is still.

| Who | What happens in the 144 Hz [ferry scene](experiments/living/ferry/scene.mjs) |
| --- | --- |
| Phasepaint Present | Can hold the crossing at sample 288 while the current and wind reach sample 384. Keeps the hold when you change slides. |
| Lifeblood | Resolves the crossing to 288/1152 of a turn. The cabin holds pose 8 of 32, counting from zero. The turn lies inside the `east-turn` event window, which includes 1/4 and excludes 5/16. |
| Phaseblood | Uses those pose choices to look up painted spans. Composes the hull, windows, reflection and foreground in layer order with the selected inks. |
| Browser host | Presents the pixels at the slide's crop and scale. Handles controls, visibility and the next request to draw. |

The distinction matters when diagnosing a frozen picture. If the crossing advances while pinned, inspect the host's input first. If the right turn selects the wrong pose, inspect Lifeblood. If an old reflection survives the correct pose change, inspect how Phaseblood repaints the exposed water.

## From artwork to playback

- **[Rillpaint](https://github.com/bayleafwalker/rillpaint)** is an independent editor for indexed art, palette motion and individual maps. Keep the editable `.rill` project. Export a map PNG for further work or a QFP painting for the [pack player](web/).
- **Phasepaint Studio** covers the [scene editor](experiments/living/), [map tools](studio/maps/) and related authoring tools. Keep editable scenes, named bindings and recorded takes together. The [scene compiler](blood-native/life/) can bake a v2 scene into an LFB1 program for playback.
- **[Phasepaint Present](present/)** owns the slides, captions, views and controls. In [The last crossing](present/stage/) a slide and a standalone painting use the same compiled work. The separate SVG workshop has its own drawing path.
- **Phasepaint Player** is the viewing application. The [native player](blood-native/) and browser hosts each support specific formats. An [offline edition](experiments/applications/collection/) can include its own viewer.
- **Phasepaint SDK** names the integration interfaces for another host. Start with [`openProgram`](experiments/living/lifeblood/program.mjs) in JavaScript or the [native phase and membership streams](blood-native/life/#stream-performances). These interfaces live in this repository. No separate SDK installation is required.

## What runs today

**Blood** is the implementation language. Phaseblood and Lifeblood name responsibilities within the existing builds. The [native build](blood-native/default.nix) combines the Blood source units. The [WebAssembly build](experiments/living/lifeblood/build.sh) includes the clock kernel, portable reader, event tests and span painter in one `life.wasm`. The size of that module includes all of them.

| Responsibility | Code to follow |
| --- | --- |
| Phaseblood validates and indexes the program | [`life_expand`](blood-native/life/transport.blood) expands compact LFD1 data. [`life_index`](blood-native/life/program.blood) checks LFB1 dimensions, schedules, event windows, layer offsets and runs. |
| Lifeblood resolves time | [`life_phase` and `life_slot`](blood-native/src/phasepaint.blood) use integer arithmetic. [`life_turn`, `life_choose` and `life_active`](blood-native/life/program.blood) select turns, poses and event membership. |
| Phaseblood draws | [`life_paint` and `life_patch`](blood-native/life/program.blood) compose a frame or repair affected rows on native playback. The [Wasm entry points](experiments/living/lifeblood/abi.blood) use the full span painter. |
| The host controls playback | [Browser hosts](experiments/applications/hosts/) and the [native host](blood-native/) supply time, map device input, handle presentation and decide when to deliver events or save history. |

The current `life_choose` writes pose indices into the same table that the renderer uses to detect changes. Separating that bookkeeping from the temporal calculation is [planned work](NEXT.md#implementation-queue). Existing paths, function names, `nix run .#blood`, Wasm exports and pack identifiers stay valid.

### Exact inputs and outputs

For a fixed program a sample number or an ordered vector of absolute turns determines the pose indices and active events. The renderer also needs the paint and any ink overrides. A host may ask for events without drawing and may render the same poses with different inks.

- **Sample input.** For each clock, take `n = ((sample % d) * step + offset) % d` from its schedule. A layer with `k` held poses selects `floor(n * k / d)`. A static layer always uses pose zero.
- **Supplied turns.** Provide one pair per clock in scene order, including unused clocks. At the binary boundary each pair contains two unsigned 32-bit integers with `0 <= n < d`. These turns already include any desired offset. Keep the clock names and order with the matching program revision, since LFB1 stores the slots without their names.
- **Events.** Membership uses half-open windows that can wrap through zero. Seeking and scrubbing are read-only. A host that needs entry notifications must track transitions. A window entirely between samples can go unseen. The [native journal](blood-native/life/#event-delivery) records sampled entries during playback or explicit delivery.

### Compatibility

A `.qfp.gz` filename can carry different programs. Check the decoded header and the reader's capabilities. The native player reverses the QFP2 transport filter before checking the [QFP1 palette format](blood-native/#frame-contract). The earlier [LF01 extension](experiments/living/lifeblood/#lf01-pack-extension) adds exact track timing. [LFB1](blood-native/life/#program-contract) stores independently timed layers and events. Its compact LFD1 transport expands before validation of the resulting program. The [browser QFP viewer](web/) and the LFB1 host in the talk have different entry points.

The Night Mail and the Orchard use separate shaders. A Phasepaint work can use a specialised renderer. Measure each playback path on its own terms.

## Check the boundary

From the repository root with Node 24, pin the ferry, let the other clocks advance and change only the cabin inks. Both queries reuse the same event window. Copy the first frame because the player reuses its output buffer.

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {openProgram} from './experiments/living/lifeblood/program.mjs'
import {ferry} from './experiments/living/ferry/scene.mjs'

const p = await openProgram(read('experiments/living/lifeblood/life.wasm'),
  gunzipSync(read('experiments/living/ferry/last-ferry.qfp.gz')))
const turns = p.phasesAt([288, 384, 384])
assert.deepEqual(turns, [[288, 1152], [144, 240], [384, 432]])
assert.deepEqual(p.eventsAtPhases(turns), ['east-turn'])
const lit = p.drawPhases(turns).slice()
const inks = [...p.palette]
const layers = ferry().layers
for (const [id, ink] of [['saloon', 0xff513721], ['lamplight', 0xff75552b]]) {
  const index = layers.findIndex(layer => layer.id === id)
  assert.ok(index >= 0)
  inks[index + 1] = ink  // The background occupies slot zero.
}
assert.notDeepEqual(p.drawPhases(turns, inks), lit)
assert.deepEqual(p.eventsAtPhases(turns), ['east-turn'])
assert.deepEqual(p.drawPhases(turns), lit)
assert.deepEqual(p.eventsAtPhases(p.phasesAt([360, 384, 384])), [])
JS
```

The [native and Wasm checks](NEXT.md#current-baseline) also cover bad input, distant seeks, independent reference pixels and event delivery. Keep both builds on the same source revision when comparing them.
