# The Blood scene compiler

[Phaseblood and Lifeblood](../../ARCHITECTURE.md) · [Implementation queue](../../NEXT.md#implementation-queue)

The compiler turns editable scenes into programs for Phasepaint Player. In the
Phaseblood engine, Lifeblood evaluates the timing and event windows in each
validated program. The renderer uses the selected poses to compose a frame.

[Try the applications](../../experiments/applications/) · [Open the scene lab](https://bayleafwalker.github.io/phasepaint/experiments/living/)

Build with Nix at the repository root. The first example compiles
[editable JSON](../../experiments/living/scene.json) and a second scene from
the [collection](../../experiments/living/collection.living). Redirect only
to fresh files. The shell opens the destination before validation.

```sh
player="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
export PP_PACK_DIR="$(mktemp -d)"
"$player" --compile 144 north-mole < experiments/living/collection.living > "$PP_PACK_DIR/demo.qfp.gz"
"$player" --compile 144 < experiments/living/scene.json > "$PP_PACK_DIR/reed-light.qfp.gz"
"$player" --check
"$player" --check demo 600
"$player" --events demo 288
"$player"
```

## Reproduce the compiler checks

Run the independent JavaScript pixel oracle against the native compiler and
the damaged-pack/CLI checks against the same executable.

```sh
player="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
PLAYER="$player" node --test --test-isolation=none experiments/living/blood-compiler.test.mjs
python3 blood-native/negative.py "$player"
```

On 2026-12-29, the compiler suite passed 9 tests, including both entries of
`collection.living`; the native loader suite passed 74 checks.

The native compiler and player require neither a JS engine nor a model.
Blood reads the source, checks it, resolves rational clocks, bakes static
and moving masks, and indexes the resulting spans. The C boundary handles
streams, compression, SHA-256 via OpenSSL, sine via libm, local journal
storage and SDL. Nix assembles the Blood source units for one compilation.
The browser builds the same span and event reader into [life.wasm](../../experiments/living/lifeblood/).
[openProgram](../../experiments/living/lifeblood/program.mjs) accepts
decompressed bytes. Serve trusted built-in packs or bound decompression
before passing user data to this interface.

## Input and timing

Use an editable v2 scene, a v1 envelope around a v2 scene, or a v1 collection
of envelopes with a scene id. Every envelope digest is checked against its
exact embedded scene bytes. Keep the compact serialization from the editor.
Reformatting JSON inside the scene changes the digest. A digest checks
integrity, it does not authenticate a publisher. Only the selected scene
passes through the full compiler. The previous v1 tick scene reader and
LF01 exporter remain in the JS authoring tools.

The clock defaults match [drivers.mjs](../../experiments/living/drivers.mjs).
To specify all inputs externally, use a JSON object with `scene` and
`drivers`. Supply each named input exactly once. For example, wrap the
contents of Reed Light's scene file with the following driver array.

```json
[
  {"id":"sway","seconds":[160,351],"offset":[1,8]},
  {"id":"glow","seconds":[86400,1],"offset":[32,163]}
]
```

Periods are positive rational seconds. Offsets and half-open event endpoints
are rational fractions in [0,1). Endpoints can wrap through zero. Every
component must fit u32. The compiler reduces each sample increment and
offset before finding their common denominator, rejecting an irreducible
modulus beyond u32. Playback uses integer arithmetic after the procedural
masks have been baked. Large offsets and elapsed times never enter a
floating-point phase calculation. A sampled event entirely between two
samples is invisible to playback.

## Supply independent turns

With North Mole installed as `demo.qfp.gz` above, hold the lamp at the
start of `passing-light` and change just the water. Each output is a
96 × 48 RGBA rectangle (18,432 bytes).

```sh
"$player" --draw-phases demo 2 5 0 1 > "$PP_PACK_DIR/calm.rgba"
"$player" --draw-phases demo 2 5 1 2 > "$PP_PACK_DIR/swell.rgba"
"$player" --events-phases demo 2 5 1 2  # passing-light
"$player" --events-phases demo 5 12 1 2 # end excluded
```

Pass one decimal numerator and positive denominator per LFB1 clock in
the original scene's `clocks` order, even for unused clocks. The order
of any `drivers` array is immaterial. A static zero-clock program takes
no pairs. Component magnitudes must fit unsigned 64 bits. Negative
numerators wrap through zero. After reduction each denominator must fit
unsigned 32 bits. Malformed vectors exit with status 2 before emitting
output. Both commands seek directly without advancing a journal.

These are absolute turns. The player applies neither sample-rate conversion
nor the compiled offset to them. To supply the same values from JavaScript,
see [the Wasm player](../../experiments/living/lifeblood/#drive-a-compiled-painting).

### Stream performances

Keep one native process open for an entire take. Both commands accept
1 to 1,000,000 absolute poses and bypass the event journal.

```sh
python3 -c 'import struct,sys; sys.stdout.buffer.write(struct.pack("<8I",2,5,0,1,5,12,1,2))' > "$PP_PACK_DIR/turns.bin"
"$player" --phase-stream demo 2 < "$PP_PACK_DIR/turns.bin" > "$PP_PACK_DIR/pair.rgba"
"$player" --membership-stream demo 2 < "$PP_PACK_DIR/turns.bin" > "$PP_PACK_DIR/pair.bits"
```

Supply one headerless record per frame. Each clock in program order takes
two little-endian unsigned 32-bit words with `0 <= numerator < denominator`.
Fractions can be unreduced. A program with no clocks takes empty stdin.
The host owns the painting revision, named bindings and presentation times.
Repeated and out-of-order poses are supported.

Read one flushed response per record. The first command emits tightly packed
RGBA8, width × height × 4 bytes. The second emits a little-endian u64 with
bit i set when event i is active. The example yields 36,864 image bytes
and two membership values, 1 and 0, for North Mole. Read while writing so
neither pipe fills. Close stdin after the last record. Status 2 means invalid
input, including trailing bytes. Complete responses before an error may have
been emitted. Check the final exit code before keeping an exported take.

## Program contract

LFB1 shares the native `.qfp.gz` catalog and uses its own magic. The
decompressed file is a little-endian u32 array. Ranges exclude their ends.

| Section | Contents |
| --- | --- |
| Header | ASCII LFB1, width, height, samples per second, clock count, layer count, event count, opaque RGBA fill |
| Each clock | Modulus, step and offset, with both residues below the modulus |
| Each event | Zero-based clock index, start numerator and denominator, end numerator and denominator, id length, 48 words of ASCII slug storage |
| Each layer | Opaque RGBA ink, clock index or 64 for static, pose count, pose count + 1 absolute word offsets, then the run data |
| Each pose | Pairs of absolute start and end pixel indices in increasing order, one row per run using a 1720-pixel stride |

Each layer stores its own poses once. At a given sample the interpreter
selects a pose for every layer, then replays in paint order. Even layers
that cross need no product of their clock periods. A held composite skips
drawing. A changed composite repaints the logical rectangle and marks
only changed 32 × 24 tiles for upload. The SDL viewer fits the authored
crop in the window. `--seek demo N` still writes the full 1720 × 720 RGBA
reference canvas. `--crop-stream demo COUNT` writes just the authored RGBA
rectangle at samples zero through COUNT−1, up to a million frames.

## Native phase-selection profile

On 2026-12-29, I compared `life_choose` as written with a temporary
per-draw cache of 64 `u64` clock turns. The cache used
`Vec.filled<u64>(64, 0xffffffffffffffffu64)` and computed a turn only when
its clock entry still held the sentinel. Both native and Wasm pixel-oracle
checks passed for the cache candidate: Wasm frames matched the scalar oracle,
and native incremental output matched a full repaint. It was not retained: the
Wasm module grew from 8,417 to 10,338 bytes, and the same Wasm benchmark became
slower.

| Fixture | Baseline Wasm µs/frame | Cache Wasm µs/frame | Baseline native ns/draw | Cache native ns/draw |
| --- | ---: | ---: | ---: | ---: |
| Reed Light | 3.19 | 3.42 | 60 | 70 |
| North Mole | 7.87 | 8.51 | 150 | 140 |

The Wasm values are the medians printed by
[`bench.mjs`](../../experiments/living/lifeblood/bench.mjs) in paired
baseline and candidate builds. The native values are the median of seven
384-draw `--bench demo` runs on each fixture. SDL's nanosecond timer quantizes
these very short calls, so the 10 ns native differences are not strong evidence
of a win; the Wasm runs consistently favored the baseline. Both native
executables were 285,056 bytes. These small fixtures have two or three animated
layers, so the measurements do not establish behavior for a 64-layer scene.

To repeat the baseline measurements from the repository root:

```sh
player="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
for scene in reed-light north-mole; do
  packdir="$(mktemp -d)"
  cp "experiments/living/lifeblood/programs/$scene.qfp.gz" "$packdir/demo.qfp.gz"
  PP_PACK_DIR="$packdir" "$player" --bench demo
  rm -rf "$packdir"
done
node experiments/living/lifeblood/bench.mjs
```

The native benchmark prints one timer sample per pose after warmup. The Wasm
benchmark times the scalar and Wasm renderers and checks a sampled-pixel sum
before reporting runtime. Keep the simpler phase-selection loop until a
workload with many shared clocks shows a repeatable gain large enough to
justify cache storage and initialization.

The JSON reader accepts unescaped printable ASCII strings, signed integers,
arrays, objects and null. It rejects duplicate keys, fractions, exponents
and trailing input. Limits include 32 MiB source, depth 32, 278,528 nodes,
one million duplicate-key comparisons and 32 MiB decompressed program.
The canvas may be up to 1,048,576 pixels on an edge and 4,294,967,295 in
all, with an opaque full-canvas first plate. Up to 64 layers, clocks and
events each, 4,096 poses per layer and 1–1000 Hz are accepted, subject to
the other limits. A coverage mask holds at most 4,194,304 pixels. Pose paths
and joint offsets reach 1,048,576 pixels either way. Poses, binary cutouts and articulated quarter-turn
rigs use the [editor conventions](../../experiments/living/MASKS-AND-JOINTS.md).

The authoring tool, binary LFB1 reader and LFD1 expander share a
4,096-pose ceiling. A minute at 60 Hz requires 3,600 poses for an update
on every sample. The indexed QFP and LIFT tables still hold 384 slots.
The JSON compiler writes spans from solid rectangles and cropped masks, so
its work never follows the canvas area. Over all poses it accepts
1,073,741,824 painted rows of solid rectangles and mask pixels together.
Playback of an LFB1 program has its own limit of 64 million painted cells
across all poses, checked in the finished program however it was made.

The JSON parser allocates from input length, with at most 278,528
eleven-word slots plus one word (23.375 MiB plus eight bytes). Ten words
describe each node. A tail index records direct array children so seeking
a joint at pose 4,095 no longer walks through the previous 4,095 entries.
The aggregate limit fits sixteen 4,096-entry joint paths and a separate
translation path on the tested small scene. Additional paths can still
exceed it in a source under 1 MiB. Duplicate-key checks charge every
comparison to the work guard, including different-length keys. Scanning
is linear and bounded by the source size, so masks cost no guard steps.

### Larger canvases

A canvas wider than 1720 or taller than 720 compiles to LFB2. It is the
LFB1 layout with the magic `LFB2` and run addresses that use the
painting's own width as their stride. The compiler keeps LFB1 for every
canvas that fits it, so existing packs and their readers are unaffected.
[The contract](../../assurance/large/CONTRACT.md) gives the limits.
LFB2 has no limit on painted cells, only the 32 MiB that hold its spans.
[LFD2](../transport/README.md#lfd2) is its span transport. As with every
painting, the player reads these gzipped.

The desktop player draws a view of an LFB2 painting, never a buffer the size
of its canvas. Arrows or a drag pan, `+`, `-` or the wheel zoom, and `0`
fits the whole painting. Arrows still switch scenes in a folder of several.
A window draws at most one cell for each painted or screen pixel.
Zooming starts at the fit, a whole number of screen pixels where the
painting is smaller than the window.

`--seek demo N` writes the whole canvas when it is at most 4,096 pixels on
an edge and 4,194,304 in all. Beyond that, and for any detail, name a view:
the world rectangle, the output size up to 3440 × 1440 and optionally a
mask of clocks to hide. Output cells sample the rectangle by the contract's
pixel-centre rule.

```sh
"$player" large.phasepaint --seek demo 7 65473 65499 64 36 1280 720
"$player" large.phasepaint --draw-phases demo 2 6 1 2 --view 0 0 65537 65535 320 180 1
```

The other commands that write whole frames (`--dump`, `--stream`,
`--compare`, `--crop-stream`, `--sample-stream`, `--phase-stream`, `--flow-stream`)
keep the same surface limit. `--check` on a large painting checks damage and
replay on the whole-canvas view and on a detail of the far corner.
`--events`, `--trace`, `--stack-phases` and the event commands work at any size.

[large.blood](large.blood) holds the expansion and view drawing that the
player and [libphasepaint](../../sdk/native/README.md#large-paintings) share.
The browser player, Light desk and Remix read LFB2 through
[painting-file.mjs](../../experiments/living/lifeblood/painting-file.mjs), as do
the browser SDK, its embed element and the independent Python reader.

## Event delivery

`--events demo N` lists currently active ids without writing anything.
Set `PP_EVENT_LOG` to a local file to journal entries during playback.
The opt-in headless equivalent can replay a bounded prefix.

```sh
export PP_EVENT_LOG="$PP_PACK_DIR/entries.log"
"$player" --deliver demo 1100
"$player" --deliver demo 1100
cat "$PP_EVENT_LOG"
```

North Mole records `passing-light` at 288 and 1008 once per decoded program
digest. Each line contains that digest, the event id and the sample. The
journal suppresses previously delivered or earlier samples for the same
program and event, including after process restart. It locks on each
entry and fails on contention, malformed records or a full 1 MiB log.
Choose a fresh path for a new performance. This is a local history, with
no guarantee of external message delivery or crash recovery after a torn
write. Reading and syncing a large log may stall a frame. Logging is off
unless a path is supplied.
