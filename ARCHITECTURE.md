# Phasepaint architecture

[Make a scene](studio/WORKSHOP.md) · [Play the talk](https://kotona.app/phasepaint/) · [Engineering direction](DIRECTION.md) · [Implementation queue](NEXT.md#implementation-queue)

*Pictures you can keep directing after they're drawn.*

**Phasepaint** is an interactive visual medium and the family of tools for
working in it. A reader who pauses [a sorting office](https://kotona.app/phasepaint/#post)
and a writer who embeds that diagram both use Phasepaint. Neither needs
to have painted an envelope.

**Phaseblood** is the engine that runs a scene. Its temporal core,
**Lifeblood**, answers two questions for a given instant. Which pose
does each layer hold? Which events are active?

## What do you make?

| Term | What to keep | Example |
| --- | --- | --- |
| **Phasepaint scene** | An authored description of the artwork, its layers, inputs and behaviour. Keep the editable source and its assets. | [The Last Collection](present/stage/post/scene.mjs) |
| **Living painting** | A work you can watch, pause or direct. | [Last Ferry](https://kotona.app/phasepaint/painting/#ferry) |
| **Living diagram** | A work that explains a relationship you can explore. | [One letter, two endings](https://kotona.app/phasepaint/#split) |
| **Phasepaint presentation** | A sequence of directed views and explanations. Each can refer to an existing scene. | [The last crossing](https://kotona.app/phasepaint/) |
| **Performance** | A recording of inputs and changes over time. Preserve their order, timebase and relationship to the scene. The editor calls a recording a take. | [Record and redirect a performance](experiments/living/) |
| **Edition** | A self-contained publication for a particular audience, with everything needed to play it. It can be a file or a directory. | [Publish a reader or website](present/stage/#make-a-version-of-your-own) |

A painting and a diagram describe what someone sees. The same scene can
serve both purposes. A performance can change without altering a scene.
An edition can contain multiple scenes and performances. Keep the source
and project when you publish. A reader may contain only the selected views.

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

## How a scene runs

```mermaid
flowchart TD
    R["Rillpaint and other art tools"] -->|Artwork| S["Phasepaint Studio"]
    S --> A["Phasepaint scene"]
    A -->|Compile| C["Compiled scene"]
    P["Phasepaint Present"] -->|Views and explanations| D["Edition"]
    C --> D
    D --> V["Phasepaint Player or SDK host"]
    H["Performance, controls or data"] -->|Input binding| V
    V -->|Program| L
    V -->|Phases| T
    subgraph Engine["Phaseblood"]
      L["Load and validate resources"] --> T["Lifeblood"]
      T -->|Selected poses| X["Render and composite"]
      L -->|Art and ink| X
      X --> B["Surface updates"]
    end
    T -->|Active events| V
    B -->|Pixels| V
```

This diagram describes responsibilities. Native and WebAssembly are
build targets. CPU and GPU describe where work runs. A WebAssembly host
can use the CPU alone or hand some work to a GPU. The two choices are
independent. A palette painting can also go straight from Rillpaint to a
compatible Player.

## What runs today

**Blood** is the implementation language. Phaseblood and Lifeblood name responsibilities within the existing builds. The [native build](blood-native/default.nix) combines the Blood source units. The [WebAssembly build](experiments/living/lifeblood/build.sh) includes the clock kernel, portable reader, event tests and span painter in one `life.wasm`. The size of that module includes all of them.

| Responsibility | Code to follow |
| --- | --- |
| Phaseblood validates and indexes the program | [`life_expand`](blood-native/life/transport.blood) expands compact LFD1 data. [`life_index`](blood-native/life/program.blood) checks LFB1 dimensions, schedules, event windows, layer offsets and runs. |
| Lifeblood resolves time | [`life_phase` and `life_slot`](blood-native/src/phasepaint.blood) use integer arithmetic. [`life_turn`, `life_choose` and `life_active`](blood-native/life/program.blood) select turns, poses and event membership. |
| Phaseblood draws | [`life_paint` and `life_patch`](blood-native/life/program.blood) compose a frame or repair affected rows on native playback. The [Wasm entry points](experiments/living/lifeblood/abi.blood) use the full span painter. |
| The host controls playback | [Browser hosts](experiments/applications/hosts/) and the [native host](blood-native/) supply time, map device input, handle presentation and decide when to deliver events or save history. |

The [timing reader](experiments/living/lifeblood/#read-poses-without-drawing) exposes the boundary directly. It validates the same program, calls the existing Wasm `phase`, `slot` and event functions and skips the output surface. It still loads the painting and the complete module. In the draw path, `life_choose` writes poses into the same table that the renderer uses to detect changes. Separating that bookkeeping inside the native engine is [planned work](NEXT.md#implementation-queue). Existing paths, function names, `nix run .#blood`, Wasm exports and pack identifiers stay valid.

### Exact inputs and outputs

```text
evaluate(scene, phases) → visual state + events
```

Visual state here means a pose selection for the layers. A fixed program and its clock inputs determine those poses and the active events. A host can query events without drawing. It can also ask Phaseblood to render the same poses with different inks.

- **Sample input.** For each clock, take `n = ((sample % d) * step + offset) % d` from its schedule. A layer with `k` held poses selects `floor(n * k / d)`. A static layer always uses pose zero.
- **Supplied turns.** Provide one pair per clock in scene order, including unused clocks. At the binary boundary each pair contains two unsigned 32-bit integers with `0 <= n < d`. These turns already include any desired offset. Keep the clock names and order with the matching program revision, since LFB1 stores the slots without their names.
- **Events.** Membership uses half-open windows that can wrap through zero. Seeking and scrubbing are read-only. A host that needs entry notifications must track transitions. A window entirely between samples can go unseen. The [native journal](blood-native/life/#event-delivery) records sampled entries during playback or explicit delivery.

### Compatibility

A `.qfp.gz` filename can carry different programs. Check the decoded header and the reader's capabilities. The native player reverses the QFP2 transport filter before checking the [QFP1 palette format](blood-native/#frame-contract). The earlier [LF01 extension](experiments/living/lifeblood/#lf01-pack-extension) adds exact track timing. [LFB1](blood-native/life/#program-contract) stores independently timed layers and events. Its compact LFD1 transport expands before validation of the resulting program. [LFC1](assurance/composite/CONTRACT.md) puts up to 256 layers over a full-colour background; the native player and the browser reader open it. The [browser QFP viewer](web/) and the LFB1 host in the talk have different entry points.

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
const {poses, events} = p.evaluate(turns)
assert.deepEqual(events, ['east-turn'])
const lit = p.drawPhases(turns).slice()
const inks = [...p.palette]
const layers = ferry().layers
assert.equal(poses[layers.findIndex(layer => layer.id === 'saloon')], 8)
for (const [id, ink] of [['saloon', 0xff513721], ['lamplight', 0xff75552b]]) {
  const index = layers.findIndex(layer => layer.id === id)
  assert.ok(index >= 0)
  inks[index + 1] = ink  // The background occupies slot zero.
}
assert.notDeepEqual(p.drawPhases(turns, inks), lit)
assert.deepEqual(p.evaluate(turns), {poses, events})
assert.deepEqual(p.drawPhases(turns), lit)
assert.deepEqual(p.eventsAtPhases(p.phasesAt([360, 384, 384])), [])
JS
```

The [native and Wasm checks](NEXT.md#current-baseline) also cover bad input, distant seeks, independent reference pixels and event delivery. Keep both builds on the same source revision when comparing them.

## Embedding a scene

Begin with [the SDK examples](EMBED.md). For a website, the page can
serve the artwork, a small module worker and the Wasm engine beside the
article. An application can supply phases and read events without taking
on the presentation controls. A game can use [the same event data](experiments/applications/game/).
These interfaces can be used directly today. A separately versioned
engine distribution and a common backend for every format remain open
engineering questions.

## How to decide whether to extend the medium

Start with a scene a person wants to direct. Use it in two contexts and
check the same inputs, events and pixels in both. Measure the cold visit,
cache reuse, sustained presentation and cost of revising the work. Compare
with a simpler fixed asset where that serves the audience. A new capability
belongs in Phaseblood when it also helps another host. Keep a slide title,
print pagination and speaker controls in Present.

[The shared-player study](present/stage/FINDINGS.md) supports illustrated
talks and living diagrams. [The engineering direction](DIRECTION.md) and
[roadmap](ROADMAP.md) describe what still has to be proved.

In [The evening post](present/stage/counter/), two real queues supplied
the pickup order. The author chose to slow the explanation down. The
recorder owns the nanoseconds and the line order, Lifeblood owns the
pickup windows in the picture, and Present lets the reader line up a
first pickup with a last one. The website ships the same Phaseblood
module and browser player as the ferry edition. The entire explanation
can change while those two files stay byte-identical.
