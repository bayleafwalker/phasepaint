# Lifeblood

[Phase input design and next release](../../../NEXT.md#q1--let-the-host-supply-the-phases)

[Try the scene lab](https://bayleafwalker.github.io/phasepaint/experiments/living/) · [Reed Light](packs/reed-light.qfp.gz) · [North Mole](packs/north-mole.qfp.gz)

Lifeblood is the exact phase runtime in Phasepaint. A turn lasts a rational
number of seconds. The artist decides how many poses to hold during that turn.
The player can seek to any supported sample without stepping through earlier
frames. Change the sample rate in the lab, scrub a second input independently,
then step through a single clock's poses.

Run the included 144 Hz packs on Wayland from the repository root. Press
Left or Right to switch paintings. F3 toggles statistics.

```sh
PP_PACK_DIR="$PWD/experiments/living/lifeblood/packs" nix run .#blood
```

Build your own collection at any integer rate from 1 to 1000 Hz. The
destination directory must be new.

```sh
folder=$(mktemp -d)
node engine/living-bridge.mjs experiments/living/collection.living --exact --hz 144 --collection-dir "$folder/packs"
PP_PACK_DIR="$folder/packs" nix run .#blood
```

## Compile a living scene directly in Blood

The [native compiler](../../../blood-native/life/) reads v2 JSON or a
verified collection on standard input and emits a gzip-compressed LFB1
program. No Node installation or build-time JavaScript is needed. Try its
[Reed Light](programs/reed-light.qfp.gz) and [North Mole](programs/north-mole.qfp.gz)
programs with the current native player.

```sh
player="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
export PP_PACK_DIR="$(mktemp -d)"
"$player" --compile 144 north-mole < experiments/living/collection.living > "$PP_PACK_DIR/demo.qfp.gz"
"$player" --compile 144 < experiments/living/scene.json > "$PP_PACK_DIR/reed-light.qfp.gz"
"$player" --events demo 288
"$player"
```

The first examples above use the earlier LF01 palette format. The newer
LFB1 programs store independent layers and support much longer overlapping
motions. The [wallpaper and dashboard](../../applications/hosts/) read
the same LFB1 file as Wayland. The editor remains a separate authoring
surface and can open the original editable collection.

## Drive a compiled painting

Given the decompressed North Mole LFB1 bytes, hold the lamp and move only
the water. The same player can immediately return to sample playback.

```js
import {openProgram} from './program.mjs'

const p = await openProgram(wasmBytes, decoded)
const turns = [[2, 5], [0, 1]] // turn, swell
const calm = p.drawPhases(turns).slice()
turns[1] = [1n, 2n]
const swell = p.drawPhases(turns).slice()
const active = p.eventsAtPhases(turns) // ['passing-light']
const sampled = p.draw(288)
```

Both draw methods reuse one RGBA array. Copy frames you want to keep.
Both event queries are read-only and return active names in declaration
order. Intervals include the start and exclude the end, even through zero.

Supply exactly `p.clockCount` pairs in the compiled scene's `clocks` order.
For a named phase map use `scene.clocks.map(({id}) => phases[id])`.
LFB1 omits clock names, so keep the mapping with the matching program
revision. Each turn replaces the entire sampled phase, including offset.
Use safe integers or BigInt. The numerator wraps modulo the positive
denominator, which must fit u32 after reduction. Invalid vectors throw
before replacing the frame. [Native CLI examples](../../../blood-native/life/#supply-independent-turns)
use the same order and output dimensions.

Raw Wasm callers first index the program and keep the program and index
private. Pass disjoint, aligned slices as pointer and element count.
`program_draw_phases(data, table, pixels, inputs)` and
`program_events_phases(data, inputs, mask)` consume interleaved u32 pairs
with `0 <= n < d`. The latter writes one u64 with event zero in the low bit.
Both return 1 on success or 0 for an invalid vector without writing output.

## What runs in Blood

The native player and the Wasm module share integer phase and
pose functions, the LFB1 validator, the event predicate and the span painter. The browser prepares each layer's held masks once
as runs of opaque ink. Blood chooses a pose per layer and paints the runs
in order. Adjacent runs can overlap across layers. Solo mode clears the
other layers. Rebuilding masks, drawing the onion overlay, scheduling
samples, storing event deliveries and hosting the editor remain in JavaScript.
The browser samples every elapsed event boundary on its sample grid, draws
the latest visible sample and pauses after a stall over two seconds. A very
short event can fall entirely between samples. Rate-specific journals keep
sample numbers from different grids separate.

The browser falls back to scalar drawing above four million layer-pose pixels
or 500,000 runs. It can also use BigInt clocks when Wasm is unavailable.
The raw `paint` export validates every selected layer before clearing or
painting its output; malformed input returns failure with the destination intact.
The shared kernel is extracted from the native source by `build.sh`. Its
markers are checked before compilation. The editor also has a browser-specific mask interpreter.
Native LF01 playback uses the existing Blood palette and damage paths.

## LF01 pack extension

All words are unsigned little-endian 32-bit integers. The optional terminal
block follows the QFP1 clock and tint blocks. It begins with the four bytes
`LF01` and the sample rate. Each palette track then carries four words in order.

| Word | Meaning |
| --- | --- |
| modulus | Positive denominator for a turn |
| step | Phase advance per sample, reduced modulo the denominator |
| offset | Starting phase numerator, strictly below the denominator |
| slots | Number of held poses from 1 to 384 |

The player computes these values once per track. Multiplication stays within
u64 even at the largest valid modulus.

```text
phase = ((sample % modulus) * step + offset) % modulus
slot  = floor(phase * slots / modulus)
index = floor(slot * 384 / slots)
```

For an eight-pose turn lasting 160/351 seconds, the 12 Hz grid advances by
351/1920 and the 144 Hz grid by 351/23040. The sampled sequences repeat
after 640 and 2560 samples. Both have zero speed rounding error. Fewer
samples per turn than poses still means some poses go unseen. A zero step
is valid when sampling always lands at the same phase.

Single-clock components bake the least common multiple of their authored
pose counts. A seven-day clock with eight poses still needs only eight slots.
Overlapping independent clocks bake the joint sample sequence, subject to
the same 384-slot limit. Oversized components or irreducible denominators
above u32 fail export. The exact mode never silently rounds a clock.
Sprites and LIFT remain outside this extension. Native packs carry visible
motion. Journals and named event intervals stay in the editable scene.
Old players need a conventional export, produced by omitting `--exact`.
The new player picks the embedded rate on opening or switching packs.
An explicit player `--hz` or stress rate overrides playback speed.

## Verification and cost

Build from the repository root with Node 24, Blood and the Wasm toolchain.
The release build uses Binaryen 133 for size optimisation. Set `WASM_OPT`
to its executable or put `wasm-opt` on PATH. Otherwise the script resolves
Binaryen from the repository’s pinned nixpkgs via Nix.

```sh
sh experiments/living/lifeblood/build.sh
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
export PHASEPAINT_PLAYER="$PLAYER"
node --test --test-isolation=none experiments/living/*.test.mjs experiments/living/lifeblood/*.test.mjs engine/*.test.mjs
node experiments/living/lifeblood/bench.mjs
```

One Node 24 run on the development workstation measured the median of five
480-frame batches after warmup. It includes clock sampling and CPU drawing.
It excludes display, DOM updates, asset loading and initial compilation.

| Painting | Scalar reference µs/frame | Blood Wasm µs/frame | Span preparation ms |
| --- | ---: | ---: | ---: |
| Reed Light | 40.60 | 1.63 | 9.68 |
| North Mole | 1303.05 | 6.94 | 9.84 |

The scalar path rebuilds masks and composites full planes. The span path
prepares runs once and reuses an output buffer. This comparison measures
those implementation choices together. Both fixtures are small. Test larger
paintings separately before projecting throughput. Pixel tests compare all
652 and 240 held cells, including combinations omitted by normal playback.
Native tests independently seek, check incremental changes, corrupt records
and compare both downloadable packs byte for byte with fresh builds.

### Inspect a crossing

`program.stackAtPhases(ratios,x,y)` returns a BigInt mask of layers covering
the full-scene pixel, including hidden layers. Each layer exposes its clock
index (null for a fixed layer) and pose count. [reveals](reveal.mjs) returns
all possible front and next layers, exact shares and a witness phase vector
for each pair. A layer index of −1 denotes the fill or no further layer.

Layers sharing a clock stay together. The solver partitions each turn at
the union of its pose boundaries, weights the intervals by exact length,
then merges clocks, keeping the top two owners. Adding another group can
only push lower layers further down. This also handles correlated changes
and unequal pose counts. Shares assume independent uniform phases. A real
driver can visit a smaller set or spend different amounts of time there.
The [offline viewer](../../../studio/reveal/) opens the witnesses.

### Batch visibility of layer edits

For an ungrounded LFB1 or LFD1 program, call
`program.exposureAtPhases(ratios, points, output)` with up to 4,096
triples of world x, world y and zero-based layer index in a Uint32Array.
Each result describes reversing just that layer's coverage at the point.
A higher layer gives 0, equal ink on the layer below gives 1 and a colour
change gives 2. Supply a Uint8Array with room for one byte per point or
omit it to allocate the result. The input triples remain unchanged with
a separate output buffer. An invalid triple rejects the entire batch.
The [offline mark search](../../../studio/reveal/#find-fleeting-marks)
uses this operation with the same validated layer table as playback.
