# Night shift

The midnight sorter handles the same letter in two possible histories. The
first two attempts fail under the brass lamps. On the third, letter 357 can
go upstairs to the mint check or downstairs to the coral cross. Hold either
letter at the fork to follow its twin.

## What one tick changes

In the [recorded queue study](../../../experiments/materials/event/README.md)
both branches finish attempt three at event 1,591, tick 19,820. The earlier
recovery takes effect **at** that tick. The letter gets through. With recovery
one tick later the retry allowance has run out. The letter goes to the dead
letter queue. A tick lasts 1/3,600 second.

[Build](build.mjs) opens both event ledgers with their recorded rules. It
keeps the common approach, the recovery ticks and the two outcomes in
[letter-357.json](letter-357.json). Ordinals start at one. Some consecutive
actions share a tick. The separate pose numbers give the audience time to
see them. Distances and pauses on the belt illustrate the order of events.
Use the tick and ordinal fields for measurements.

## Two inputs, one painting

[The scene](scene.mjs) compiles to a 160 × 80 LFB1 program with 39 layers.
Two copies of the envelope coincide on the belt. The retry lights follow the
recorded delays. Separate paths behind the seals carry each outcome to its
cubby. Every pixel, moving part and event belongs to the Blood program.
Hosts supply phase pairs and may display the recorded times as text.

| Pose | Picture |
|---|---|
| 0–4 | Arrival and first attempt |
| 5–6 and 13–14 | Coral flashes after failures one and two |
| 19–20 | The third attempt, held at the brass dial |
| 21 | The two histories separate and their outcome events become active |
| 29–31 | Each letter rests in its cubby |

Pass the decompressed [program](letter-357.qfp.gz) to
[openProgram](../../../experiments/living/lifeblood/program.mjs). Both
clocks run for eight seconds per turn at 144 samples per second. Advance
both with `p.draw(t)`, or select the two poses independently.

```js
const turns = [[31, 32], [20, 32]] // early delivered, late still at the fork
const rgba = p.drawPhases(turns)
const events = p.eventsAtPhases(turns) // ['ack']
```

Swap the inputs to reveal only the late history's `dead` event. Both events
are active from 21/32 until the turn wraps. The animation repeats for a
talk. The selected letter’s history ends at the decision.

## Rebuild and verify

Run with Node 24 and the native Blood compiler from the repository root.

```sh
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
node present/stage/letter/build.mjs
node --test --test-isolation=none present/stage/letter/letter.test.mjs
```

The native check rebuilds the exact bytes and compares all 1,024 pairs of
poses and event masks with Wasm. Other checks compare the editable artwork
with playback, reject a false recovery time and catch a letter frozen at
the dial while the other one moves. Without `PLAYER` the native check skips.
