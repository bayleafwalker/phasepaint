# Paintings on a full-colour background (LFC1)

LFC1 stores one opaque full-colour picture with moving layers over it, exactly.
It is for art that LFB1 and LFB2 cannot hold without loss: a photograph-like
background, more than 64 inks, or many poses that repeat the same shape. The
[vectors](vectors.json) hold the exact answers. Change this file, the
[reference](lfc1.py) and the vectors together.

Existing formats keep their bytes and readers. A reader that does not know LFC1
refuses it by its magic. QFP, LFB1 and LFB2 remain the formats the compiler writes.

## Layout

Little-endian 32-bit words, raw or as one gzip member, alone or as the `DATA`
of a PP01 package.

| Words | Content |
| --- | --- |
| 0–7 | `LFC1`, width, height, samples per second (1–1000), clocks (0–64), layers (1–256), zero, `G` |
| 3 per clock | denominator, step, offset, as in [LFB1](../../sdk/media/LFB1.md) |
| each layer | ink, clock (64 for a still layer), poses `P` (1–4096), shapes `S` (1–`P`) |
| | `P` shape numbers, each below `S` |
| | `S+1` word offsets from the start of the file, the first being the next word |
| | the shapes: a pair (gap, length) per span |
| `G` onwards | the background, `ceil(3 * width * height / 4)` words |

The last layer ends at `G` and the background ends the file. There are no
events. A still layer has one pose. Inks are opaque `0xAABBGGRR`.

**Shapes.** A span starts `gap` cells after the end of the one before it, or
after cell 0 for the first, and covers `length` cells, at least one. A cell is
`y*width + x`. A span stays on one row and inside the canvas. Poses name shapes
so that a shape held or repeated is stored once.

**Background.** Red, green and blue bytes of each cell, row by row, each
replaced by its difference (modulo 256) from PNG's Paeth prediction from the
cells to the left, above, and above left. Cells outside the canvas are zero. Up
to three zero bytes fill the last word.

## Limits

| | |
| --- | --- |
| Width, height | 1–1,048,576 each |
| `G + width * height` | at most 8,388,608 |
| Decoded file | at most 32 MiB |

The second rule lets a player open the background to one word per cell inside
the 32 MiB it already reserves for a program. In practice the canvas is at most
about 8 million cells.

## Drawing

Phases and poses are LFB1's: a clock's phase at sample `t` is
`(t mod d * step + offset) mod d`, and a layer shows pose `floor(phase*P/d)`.
Draw the background, then the chosen shape of each layer in order. Views follow
the [large painting rule](../large/CONTRACT.md#drawing), for the background too.

## Checking a reader

[vectors.py](vectors.py) writes the files deterministically. `vectors.json` has
the SHA-256 of each view as packed RGBA8, and one-word edits to refuse.

```sh
python3 assurance/composite/vectors.py check
python3 assurance/composite/vectors.py write OUTPUT_FOLDER
python3 assurance/composite/check-player.py PLAYER
```
