# Seekable state: definitions

Three ways to give a small grid a history and still open at any sample. Grids are W x H, wrap at the
edges, and store one byte per cell in row order. T is an unsigned 64-bit step held as a BigInt.
No model, floating point or scene-supplied code takes part.

**Mixer.** `mix(a,b)` on u32 with `imul` 32-bit multiplication:
`v = (a ^ imul(b, 0x9e3779b1)); v = imul(v ^ (v >>> 16), 0x85ebca6b); v = imul(v ^ (v >>> 13), 0xc2b2ae35); return (v ^ (v >>> 16)) >>> 0`.

## 1. Linear field

State bits combine by XOR. A kernel is a list of offsets `(dx,dy)` with an odd number of entries. One step:
`next(x,y) = XOR over the kernel of now(x-dx, y-dy)`.
Over GF(2) squaring a polynomial doubles its exponents, so `2^i` steps equal **one** step with every offset
multiplied by `2^i`. Open at T with one such pass per set bit of T: at most 64 passes, no stored history.

## 2. Reversible blocks

The Critters rule on 2 x 2 blocks; W and H are even. At step t (moving state t to t+1) blocks start at
`(t & 1, t & 1)`. Count live cells in the block: with 2, leave it; otherwise invert all four cells, and if
the count had been 3 also rotate the block by 180 degrees. Invertible, so a saved state can be run either way.
A ladder stores states at `0, K, 2K, ...`. Seeking runs from the nearest rung, at most `ceil(K/2)` steps.

**Display.** The rule inverts the whole field on every step, so raw states strobe the full picture.
Show state t XOR `(t & 1)`.

## 3. Renewed growth

Time divides into epochs of E steps: `e = floor(T / E)`, `n = T mod E`. With `s = mix(mix(seed, low32(e)), high32(e))`
cell i starts frozen when `mix(s, i) % 1024 < density`. At step m (1, 2, ...) an open cell with c > 0 frozen
orthogonal neighbours in state m-1 freezes when `(mix(mix(s, i), m) & 15) < c`. Frozen cells stay frozen.
Freezing is permanent within an epoch, so one integer per cell, its arrival step, describes the whole epoch:
the state at n is `arrival <= n`. Arrival is 0 for seeds and 65535 for a cell still open after E-1 steps.
E is at most 65535.

**Season.** Growth alone jumps from full to empty at an epoch boundary. A season of even length E runs growth
for E/2 steps with `seed` and a thaw for E/2 steps with `mix(seed, 1)`, both on epoch e. A cell shows while
`freeze <= n < thaw + E/2`. The season closes without a jump when both maps finish before E/2.
