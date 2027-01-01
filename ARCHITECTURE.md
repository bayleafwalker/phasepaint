# Phasepaint

*Pictures you can keep directing after they're drawn.*

Phasepaint is an interactive visual medium and the family of tools for
working in it. A reader who pauses [a sorting office](https://kotona.app/phasepaint/#post)
and a writer who embeds that diagram both use Phasepaint. Neither needs
to have painted an envelope.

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

## Where the work happens

| Name | Who uses it | Responsibility |
| --- | --- | --- |
| [Rillpaint](https://github.com/bayleafwalker/rillpaint) | Artists | Independent pixel editor for indexed paint, palettes, masks and material artwork. Its QFP export opens in the Player. |
| [Phasepaint Studio](studio/WORKSHOP.md) | Creators | Compose scenes, direct motion, light and cameras, connect inputs and record performances. The [scene editor](https://bayleafwalker.github.io/phasepaint/experiments/living/) and specialised desks are available separately. |
| [Phasepaint Present](present/stage/) | Authors and educators | Direct views, arrange explanations, bind recordings, print handouts and publish living diagrams and presentations. |
| [Phasepaint Player](web/) | Viewers | Open a work on its own, in a browser, on a desktop or inside another page. Each host advertises the formats it accepts. |
| [Phasepaint SDK](#embedding-a-scene) | Developers | Integrate playback and control into a website, application or game. Today the public integration points are source examples and interfaces. |
| **Phaseblood** | Engine developers | Execute compiled scenes, from validation through rendering and changes to a surface. |
| **Lifeblood** | Engine developers | Evaluate independent phases, select poses and determine active events. This name is internal to Phaseblood. |
| **Blood** | Contributors | The programming language used to implement the shared execution code. |

Rillpaint has its own repository, projects and releases. An artist can
also bring artwork from other tools. Studio and Present are ways into the
medium. Player and SDK allow others to use it independently of either.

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

### Lifeblood evaluates time

```text
evaluate(scene, phases) → visual state + events
```

Visual state here means a pose selection for the layers. A turn is a
rational pair. A layer with eight poses at 3/8 selects zero-based pose
three. Event intervals include their start and exclude their end, with
wraparound. Equal inputs to a validated scene give the same selection and
active events whatever the order of previous seeks. Active events describe
membership at that moment. They do not recover every event crossed during
a jump.

A host supplies a sample or one phase per clock. It can repeat an input,
step it backwards, seek across a long interval or bind an observation
to a turn. In [the post office](present/stage/post/), 57 waiting letters
give the mail clock 57/61. The other clocks keep their own time. In
[Night Shift](present/stage/letter/) the host preserves the exact event
tick and ordinal separately from the slower movement shown to the reader.

### Phaseblood executes a scene

Phaseblood owns the contract for loading and validating a compiled
scene, bounding and managing resources, evaluating it through Lifeblood,
composing layers in order and updating the output. It includes the
interfaces between the host and the available backends. The host chooses
what time means, maps external signals to inputs, presents the result and
handles interaction, text, accessibility and device lifecycle.

The current implementation shares source, memory and calls across this
boundary. There is no additional engine download. The conceptual
`evaluate` operation above is not a new binary export.

| Responsibility | Where to inspect it today |
| --- | --- |
| Validate and index an LFB1 program | [life_index](blood-native/life/program.blood) and the [browser loader](experiments/living/lifeblood/program.mjs) |
| Resolve turns and select poses | [life_turn and life_choose](blood-native/life/program.blood) and [phase and slot](experiments/living/lifeblood/abi.blood) |
| Evaluate active events | [life_active and event_bits](blood-native/life/program.blood) |
| Paint spans and repair changed pixels | [life_paint, life_patch and life_draw](blood-native/life/program.blood) |
| Supply phases, obtain pixels and read events | [openProgram](experiments/living/lifeblood/program.mjs), [desktop and dashboard](experiments/applications/hosts/) and [Present](present/stage/time.mjs) |
| Load palette packs and switch supported render paths | [Native player](blood-native/) and [web player](web/runtime.js) |

Older documentation, filenames and symbols can use Lifeblood for the
whole LFB1 implementation. The scope here is narrower. Existing QFP and
LFB1 files, project identifiers, paths, commands and binary interfaces
keep their meanings. The [panorama](experiments/giga/) has its own shader.
The [earlier SVG workshop](present/) is a separate experiment. Support for
a work on one path does not imply support on every path.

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
