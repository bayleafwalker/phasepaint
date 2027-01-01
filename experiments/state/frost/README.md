# Frost over the cove

[Watch it](https://bayleafwalker.github.io/phasepaint/experiments/state/frost/)

Frost spreads from scattered seeds across the rocks of [the opening painting](../../../demo.png), holds, and melts.
The sea keeps its own clocks. The file is an ordinary QFP2 pack and plays in the unmodified native player.

```sh
python3 experiments/state/frost/frost.py out/demo.qfp.gz --epoch 0   # needs numpy, scipy, Pillow
PP_PACK_DIR=out phasepaint demo
CHROME=/path/to/chromium PLAYER=/path/to/phasepaint node experiments/state/frost/check-page.mjs
PLAYER=/path/to/phasepaint node --test experiments/state/frost/grow.test.mjs
python3 experiments/state/frost/check.py /path/to/phasepaint /path/to/node
```

One season lasts 1,536 ticks, 128 seconds. `--epoch` picks a different season, `--period` its length.

**Every season in one file.** [cove.gr01](cove.gr01) is 825,380 bytes: the painting without frost (808,072), the land
as runs, and three settings. [grow.mjs](grow.mjs) expands any season into an ordinary QFP2 transport, identical byte
for byte to the one `frost.py` builds. A host plays each on the same absolute clock and swaps files at the boundary, where
the rock is almost bare, so seasons need not repeat. Expanding took about 0.3 s and 16 MB per season in Node on one
workstation. Do it ahead of the boundary. Nothing executable travels in the file.

GR01 is little-endian: `GR01`, then u32 seed, period in ticks, seeds per 1,024 cells and run count; that many
`(gap from the previous start, length)` u32 pairs over row-major pixels; then the gzip QFP2 painting. The first gap counts
from zero. It is an experiment, not a supported format.

**The page** ([index.html](index.html)) starts at the wall clock, so visitors share a season. One worker grows and draws each season
on its own canvas. The next is ready long before it is needed, and the page swaps canvases once it has drawn. In one
Chromium run the boundary took 86 ms against an 83 ms frame, with no tick skipped. Paused frames match the native player
at two ticks, and the SDK reader at the last u64 tick. `#tick=N` opens any moment paused. Firefox, phones and hours of
unattended play were not tried. Two seasons are resident at once.

**How it fits an existing format.** A palette key holds a pixel's freeze bank, thaw bank and shade. Each of the 24
colour banks is one moment of the season. Sixteen tracks change bank in turn, which resolves all 384 schedule steps.
Freezing lands on its simulated step. Thawing rounds to the nearest turn of the same track, at most 8 steps
or 32 ticks away.

**Checked.** The Python growth rule matches `../state.mjs` on three epochs, including one above 2^40. Two seasons match
the simulation in the native player at 20 seeks each, half of them past tick 10^12.

**Costs and limits**

- A season adds about 420 KB to an 808 KB pack (five seasons measured). The same season is 12 bytes of parameters
  in the growth file, whichever season is asked for.
- A QFP file alone repeats its season. The page swaps seasons; the native player does not.
- Between 94 and 305 of roughly 55,000 cells in four seasons were still frozen at the last step and clear together.
- About 4 to 6% of the land never freezes because no seed reaches it in time.
- The land mask is fitted to this painting by hand. No artist has used or reviewed it.
