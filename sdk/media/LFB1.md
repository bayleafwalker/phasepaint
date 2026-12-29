# LFB1 · ordered opaque layers

This document describes the decoded LFB1 representation and defines a way to reproduce the same picture and event membership without a running player. LFB1 carries no executable code. A host supplies one sample number or an ordered vector of exact clock phases. Playback history has no effect on a frame.

## File and acceptance

Read the entire decoded program as unsigned 32-bit little-endian words. Indices below count words from zero. The first four bytes are ASCII `LFB1`. Accept at most 33,554,432 bytes, at least 32 bytes and only lengths divisible by four. A [PP01 package](README.md), a gzip member and LFD1 span transport are separate outer representations. Decode those first. Never decide the representation from the file extension.

Validate the **whole** program before drawing, including poses unreachable under the default clocks. Reject a missing field, out-of-bounds offset, failed constraint or unconsumed trailing word. Check all arithmetic before indexing. Unsigned 64-bit intermediates suffice for a valid file when using the order of operations below.

| Header word | Meaning | Accepted values |
| ---: | --- | --- |
| 0 | Magic | 0x3142464c |
| 1 | Width W | 1 through 1,720 |
| 2 | Height H | 1 through 720 |
| 3 | Sample rate | 1 through 1,000 samples per second |
| 4 | Clock count C | 0 through 64 |
| 5 | Layer count L | 1 through 64 |
| 6 | Event count E | 0 through 64 |
| 7 | Background ink | Opaque RGBA8 |

The next `3*C` words describe clocks. The following `54*E` words describe events. The first layer starts at `8 + 3*C + 54*E`. Read exactly L layers in succession. There are no alignment gaps.

Ink is a word `0xffBBGGRR`. In file byte order, red comes first, then green, blue and alpha. Require alpha 255 in the background and every layer. The format has no transfer-function metadata. Preserve channel bytes exactly during composition.

## Clocks and poses

Each clock record contains `[D, S, O]` with denominator D, step S and offset O. Require D positive and both S and O strictly below D. A zero step holds the clock. Clock indices are positional, starting at zero. Names such as `turn` and `swell` come from the host or package and must stay bound to the corresponding program revision.

At unsigned 64-bit sample T, compute the phase pair using integer arithmetic.

```text
n = ((T mod D) * S + O) mod D
d = D
```

Reducing T before multiplication keeps the intermediate bounded even at sample 18,446,744,073,709,551,615. Sample zero includes the offset. The rate in word 3 schedules samples and never rescales T.

A supplied vector replaces the sample calculation with exactly C pairs in clock order. Require unsigned 32-bit components with `0 <= n < d`, including for unused slots. A host accepting signed turns can wrap the numerator by Euclidean remainder and reduce fractions before applying these bounds. A partial override must fill the remaining pairs from the sample calculation. Avoid floating point throughout pose and event evaluation.

A layer on clock k with P poses selects slot `floor(n * P / d)` for that clock. A fixed layer uses slot zero. At an exact boundary the new slot owns the pixel. Slots can be empty, visually equal or skipped between successive samples.

## Events

Every event occupies 54 words. Relative words 0 through 5 are `[clock, a, b, c, e, length]`. Require clock below C, `a < b`, `c < e` and `a * e != c * b`. Words 6 through 53 store up to 48 ASCII character codes, **one code per word**. Require length 1 through 48. The first character is a lowercase ASCII letter. Later characters may also be ASCII digits or hyphens. Names must be unique. Ignore unused character words. Writers should zero them.

The interval starts at a/b inclusive and ends at c/e exclusive, wrapping if its end is earlier in the turn. Use the same phase pair as the picture.

```text
after  = n * b >= d * a
before = n * e <  d * c
active = (after AND before) if a * e < c * b else (after OR before)
```

Report active names in file order. For a membership mask, event i occupies bit i of an unsigned 64-bit word. Querying the picture or membership delivers no notifications. A change to membership can leave all pixels unchanged.

## Layer records and spans

At layer start A, read three words `[ink, clock, P]`. Require 1 through 4,096 poses. The clock must be below C or equal to 64. The latter is the fixed-layer sentinel and requires P equal to 1. A clocked layer may also have one pose.

A minute of 60 Hz samples can use one 3,600-pose layer with clock
`[3600, 1, 0]`. LFD1 uses the same bound. Earlier readers limited a
layer to 384 poses and reject larger directories. The QFP1 indexed
palette period stays at 384.

The P+1 words starting at A+3 are absolute word offsets U[0] through U[P]. Require U[0] equal to A+3+P+1. Offsets must be nondecreasing and no greater than the program length in words. Each adjacent difference must be even. Slot j contains the word pairs in `[U[j], U[j+1])`. Equal endpoints describe an empty slot. The next layer starts at U[P]. After the final layer U[P] must exactly equal the program length.

Each pair `[a,b)` paints the cells with linear addresses a through b−1. The encoded row pitch is **always 1,720 cells**, even for a 96-pixel-wide drawing. Compute `y = floor(a / 1720)` and `x = a mod 1720`. Require all of the following.

- `a < b`, `y < H` and `b <= 1720*y + W`. A run cannot cross a row or touch row padding.
- Within one pose, a must be at least the previous b. Adjacent runs are valid. Reset this check at every pose.
- Sum `b - a` across **all** poses of **all** layers. Reject a total above 64,000,000 cells.

## Composition and view requests

Fill W × H cells with the background. Visit layers in file order, painting every run in the selected slot with its layer ink. Later ink completely replaces earlier ink. A stack query at a valid cell reports bit i for each covering layer i, including obscured layers. The background has no bit. An optional per-draw palette contains exactly L+1 opaque words, background first and then one ink per layer. Original inks apply again on the next unmodified request.

Output tightly packed RGBA8 from the upper left, left to right then top to bottom. A run beginning at (x,y) starts at byte `4*(y*W+x)` in a full frame. There is no 1,720-cell padding in the returned frame unless W itself is 1,720. A host with an explicit destination row stride adds padding only after the visible row. Validate target capacity before writing. Copy borrowed frame bytes before another draw if they must survive it.

For the SDK's integer viewport `(x,y,w,h)`, require a nonempty rectangle within the picture and positive output dimensions A × B. The current JS host caps output at 3,440 × 1,440 and may impose a tighter pixel budget. For output column i and row j, sample the composed cell at

```text
sourceX = x + floor((2*i + 1) * w / (2*A))
sourceY = y + floor((2*j + 1) * h / (2*B))
```

Use exact integer operations with sufficient intermediate width. The default viewport is the whole painting. Cropping does not change phases, event membership or the stored row pitch. Optimizations such as skipping unchanged draws must reproduce this direct evaluation.

## Reproduction vectors

The [North Mole fixture](../../experiments/living/lifeblood/programs/north-mole.qfp.gz) expands to 6,260 bytes with CRC-32 `fa5e4a44`. It has W=96, H=48, 144 samples per second, 46 layers and one event. Clock triples in order are `turn = [720,1,0]` and `swell = [192,1,36]`. The event `passing-light` covers `[2/5,5/12)` on turn.

Checksums below use the gzip CRC-32 convention over all 18,432 output bytes. These observations come from the Blood Wasm renderer through the JS SDK. They are regression witnesses for an independent implementation to compare against.

| Sample or explicit turns in slot order | RGBA CRC-32 | passing-light |
| --- | --- | --- |
| 0 | 25303589 | absent |
| 288 | cea074d0 | present |
| 299 | cea074d0 | present |
| 300 | d8ec5b4f | absent |
| 1,000,000,000 | dc161c13 | absent |
| 18,446,744,073,709,551,615 | 316d0225 | absent |
| 2/5, 0/1 | 5de9449d | present |
| 5/12, 0/1 | 5de9449d | absent |

At sample 288, viewport `(1,0,16,12)` rendered to 96 × 48 gives `3e76b300` with the event still present. Reproduce these vectors and a two-layer wraparound example with `node sdk/media/lfb1.test.mjs` from the repository root. See the [Blood implementation](../../blood-native/life/program.blood) and [host sampling code](../core.mjs) for comparison.

## Deriving work limits from validated bytes

These four limits apply equally to expanded LFD1. Count all stored poses,
including ones unreachable by the default clocks. For pose p let R(p) be
its number of run pairs and W(p) the sum of their exclusive lengths.

| JS field | Native field | Conservative ceiling |
| --- | --- | --- |
| maxSpans | max_spans | Sum of each layer's largest R |
| maxSourceWrites | max_source_writes | Source width × height plus the sum of each layer's largest W |
| maxWakeEdges | max_wake_edges | Twice the event count plus the pose count of every layer with more than one pose |
| maxWakeSpans | max_wake_spans | Twice the sum of R over all poses of those moving layers |

The first two bound a single full draw before output transfer. The latter
two bound candidate edges and run visits when building a destination's
schedule or scanning a complete cycle of pose edges once. An empty pose
costs a candidate even when its run count is zero. Each moving run belongs
to the comparisons on its two sides. There is no need to evaluate the
least common multiple of the clocks. These counts exclude validation,
sorting, host allocations, driver costs, transfer and presentation.

North Mole yields 259, 14,615, 130 and 704 respectively. Reed Light
yields 72, 4,514, 169 and 10,196. Last Ferry yields 1,561, 59,145, 278
and 14,306. A decoder may use fewer operations. The ceilings describe
the reference algorithm and do not predict elapsed time.
