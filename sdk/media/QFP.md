# Indexed software playback

This describes the SDK's QFP1 program and QFP2 transport for exact
RGBA8 playback. For a file wrapper see [PP01](README.md) and for a saved
camera see [PR01](PR01.md). Indexed metadata has zero bindable clocks.
There are no event bits, external phase holds or hidden tracks.

Read unsigned little-endian 32-bit words unless specified otherwise.
Signed words use two's complement. All offsets below index words or
pixels from zero. Reject truncation, surplus bytes, unknown sections and
out-of-range fields even for poses that will never display. Perform
extent checks without wrapping. An expanded program fits 8,388,608 words.

## QFP2 transport

The ASCII bytes QFP2 precede a block count from 1 through 2048. Each
block starts with kind and expanded word count N > 0. Append exactly N
words in block order. The next header immediately follows the payload
without alignment. Limit the entire inflated transport to 35 MiB.

| Kind | Stored payload and expansion |
| --- | --- |
| 0 | N literal words |
| 1 | 256 dictionary words then N unsigned single-byte indices |
| 2 | N unsigned little-endian 16-bit integers, zero-extended |
| 3 | Three columns, N/3 words each. Replace the first column with its inclusive prefix sums modulo 2³². Emit row by row. |
| 4 | Four columns, N/4 words each. Emit row by row. |
| 5 | N words. Emit inclusive prefix sums. Only the first input may be zero. Reject sums exceeding 2³²−1. |
| 6 | Two words A and R. Require N > 384, R < 384 and A+N no greater than the current expanded length. Copy N words from A in the expanded prefix, rotating the last 384 left by R positions. |

Columns must have equal integral lengths of at most 2048. A decoder
splitting blocks across reads must preserve the dictionary and running
sums until the block ends. Validate the result as QFP1.

## QFP1 program

The header is ASCII QFP1 followed by 1720, 720, 384, track count T
(0–64) and sprite count S (0–128). The next 1,238,400 words form the
immutable plate in top-down row-major order. Colors are RGBA bytes in
memory, numeric 0xAABBGGRR. Pixel address is 1720y+x.

Read T tracks in order. Each starts with pixel count N (1 through plate
area), bank width B (16 through 4096 in multiples of 16) and number of
banks K (1–24). Read the following arrays in order.

1. N strictly increasing plate addresses.
2. N keys, each less than B, paired with those addresses.
3. K consecutive banks of B colors.
4. 384 schedule entries, each less than 16K.

Read S sprites. Each contains width and height in 1–1720 and 1–720,
then width × height RGBA words in row-major order. Next read **384
command lists**, even for zero sprites. Each list starts with a count
(0–2048). Each command comprises sprite index below S, signed x and y
of its upper left corner and opacity (0–255).

Optional sections have four ASCII tag bytes each. They must occur once
at most in the following order.

* CLKS requires T > 0. Read T positive periods in samples.
* TINT requires T > 0. Read T flags in {0,1}, default zero.
* Either LF01 or LIFT may terminate the file.

LF01 requires T > 0 and S = 0. Read sample rate (1–1000 Hz) followed by
T records of modulus M > 0, step D < M, offset O < M and slot count
K in 1–384. These replace all CLKS timing. Otherwise the sample rate is
12 Hz and each track uses M from CLKS or 384, D = 1, O = 0, K = 384.
Period one in this default case is constant.

LIFT has group count G (1–4096) and run count R (0 through plate area).
Each group has 384 signed linear address shifts. Next come R triples
of destination address A, positive length L and group index below G.
Sum of lengths cannot exceed plate area. For every run and every
shift d in its group, including an implicit zero for validation, require
0 ≤ A+d and A+d+L ≤ plate area. With x = A mod 1720 and
dx = ((d+860) mod 1720)−860 require 0 ≤ x+dx and x+dx+L ≤ 1720.
Use nonnegative remainders.

The SDK rejects a draw bound above 66,000,000 writes. Add twice the
plate area, all track counts N, all run lengths and the largest of the
384 command list costs. Each command costs the full sprite area even
when clipped or transparent.

## Evaluate unsigned sample t through 2⁶⁴−1

Use exact arithmetic. Begin with a copy of the plate. For each track
in order, compute slot = floor((((tD+O) mod M) × K) / M). Read schedule
entry P at floor(slot × 384 / K). For key q, use bank floor(P/16)
and index 16 floor(q/16) + ((q+P) mod 16). Write that ink at the paired
address. When TINT is one, blend the ink using its alpha over the
**original plate** at that address. An untinted write copies all four bytes.

Copy this completed source to the destination. For each LIFT run in
file order take d at t mod 384. Zero does nothing, preserving any
previous write. Otherwise copy L pixels from source A+d to destination
A. Reads always use the undisplaced source, even outside the camera.

Apply the command list at t mod 384 in order, clipping sprites to the
plate. For each sprite pixel use a = floor((alpha × opacity + 127)/255).
Skip zero. Blend over the current destination. For both sprite and tint
blending each output RGB component is floor((a × foreground +
(255−a) × background + 127)/255) and output alpha is 255.

Finally sample the requested rectangle. For each axis with origin x,
extent w and output length n, output index i selects
x + floor((2i+1)w/(2n)). Emit top-down tightly packed RGBA8.

## Full-frame checks

CRC-32 over all 4,953,600 output bytes, lowercase hexadecimal.

| File from repository root | 0 | 617 | 18446744073709551615 |
| --- | --- | --- | --- |
| blood-native/packs/demo.qfp.gz | 729c9239 | d893aa43 | f2e3b777 |
| experiments/longform/demo.qfp.gz | 13229749 | b2cc939c | c1b16e60 |
| experiments/living/lifeblood/packs/north-mole.qfp.gz | b3b13279 | c69b154c | fd271b93 |

## Optional gzip allocation hint

For a QFP2 transport inside one gzip member the SDK packager can add a
14-byte size hint. Existing decoders can skip the gzip extra field and
read the same expanded words. This changes edition identity. Generate
saved PR01 records against the final file.

Start with gzip flags zero. Set FLG to 4. Immediately after the ten-byte
fixed header insert the following bytes. All numeric fields are little
endian. The deflate stream and gzip trailer are unchanged.

| Member offset | Encoding | Meaning |
| --- | --- | --- |
| 10 | u16 = 12 | total extra field length |
| 12 | ASCII QP | subfield identifier |
| 14 | u16 = 8 | subfield payload length |
| 16 | ASCII QFP2 | transport tag |
| 20 | u32 | expanded QFP1 **word** count including the header |

The count is advisory. Reject no valid artwork solely because of an
incorrect hint. Readers may ignore it. A reader using it must enforce
the ordinary expansion bounds before allocation and before each write.
Validate the final word count, all block contents, gzip length and CRC,
and the entire expanded QFP1 program before returning a renderer.

The SDK recognises only the exact header above. In Wasm a count outside the
allowed range selects directory scanning. If an in-range count proves
wrong, discard that attempt and retry once with the hint disabled.
This can temporarily cost an extra bounded arena before garbage
collection. The native reader uses a bounded growable allocation and
checks the actual word count as it reads. It can resize in place of
restarting. Neither missing nor inaccurate hints waive any work limits.
