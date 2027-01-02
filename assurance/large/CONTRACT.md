# Large paintings

One definition for every writer, reader and player. The
[vectors](vectors.json) hold the exact answers. Change this file and the
vectors together, and only with the integration owner's agreement.

## Canvas

| | LFB1, LFD1 | LFB2, LFD2 |
| --- | --- | --- |
| Width, height | 1–1,720 × 1–720 | 1–1,048,576 each |
| Area | fits the above | at most 4,294,967,295 |
| Span address | `y*1720 + x` | `y*width + x` |
| Painted cells over all poses | at most 64,000,000 | no limit |
| Decoded size | at most 32 MiB | at most 32 MiB |

Everything else is [LFB1](../../sdk/media/LFB1.md): the header, 64 layers,
clocks and events, 4,096 poses a layer, one row per span, strictly ordered
spans. A span ends at or before `4,294,967,295`, so an address always fits an
unsigned 32-bit word. Arithmetic on addresses and pixel centres needs 64 bits.

A writer emits LFB1 whenever the canvas fits it. Existing files keep their
bytes. QFP1 and QFP2 are full-canvas palette paintings at 1720 × 720 and stay so.

**LFD2** is the [LFD1 transform](../../blood-native/transport/README.md) of
LFB2 with magic `LFD2`. Positions are `y*width + x`, which is already the LFB2
address. Gap and length are minimal base-128 integers of at most five bytes and
at most 4,294,967,295. Expansion still never overlaps unread bytes.

Version 2 scenes accept the same canvas. Masks keep their own limit of
4,194,304 pixels each. `phasepaint --compile` and the browser compiler write
identical bytes.

## Drawing

A player never needs a buffer the size of the canvas. It draws a *view*: a
world rectangle sampled into an output grid by the portable pixel-centre rule.
Output cell `(i,j)` shows world cell
`x + floor((2i+1)*w / 2cols), y + floor((2j+1)*h / 2rows)`.

Work for one draw is bounded by the spans of the chosen poses plus 64 times the
output cells, whatever the canvas area. Hosts keep their own output, memory and
work limits, and refuse with their existing limit error before drawing. A full
frame at canvas size is offered only where the host's output limit allows it.

Nothing may allocate in proportion to canvas area, wrap an address, or accept a
file this page refuses.

## Checking a reader

[vectors.json](vectors.json) has `files` to accept, with the SHA-256 of the
decoded LFB2 program, and `views` with the SHA-256 of packed RGBA8 and the
active event names. `refuse` lists one-word edits that must be rejected.
[vectors.py](vectors.py) writes the files deterministically:

```sh
python3 assurance/large/vectors.py write OUTPUT_FOLDER
python3 assurance/large/vectors.py check
```

The folder gets each scene as JSON, and each program as `.lfb` and `.lfd`, raw,
plus `NAME.phasepaint`. Compiling `NAME.json` at 12 Hz must give `NAME.lfb`.
Answers come from the [independent reader](../../sdk/independent/lfb1.py),
which shares no code with the players.
