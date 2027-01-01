# Seekable state

Can a picture grow, rather than only replay stored poses, and still open at any sample? [Definitions](DEFINITION.md) ·
[implementation](state.mjs) · [measurements](measure.mjs)

Three mechanisms were built on a 96 x 48 grid and compared with baking the same 3,600 steps as LFB1-style runs.

| Mechanism | Stored bytes | Work to open anywhere | What it looks like |
| --- | --- | --- | --- |
| **Renewed growth** | 12 (parameters) | One arrival map, about 2-4 ms, then a threshold per frame | Frost spreading from scattered seeds |
| **Reversible blocks**, one saved state per 1,024 steps | 1,908 gzip for 3,600 steps; 357,345 for a million | Up to 512 steps, 6-9 ms worst | A drifting gas of specks |
| **Linear field** | 586 | At most 64 passes at any u64 step, about 1 ms median | Kaleidoscope fractals |

Baked, the block run costs 2,676,219 bytes after gzip and the growth run 23,185. Timings are single runs on one
workstation in Node. They order the methods and are not a device budget.

**Growth is the one to carry forward.** Freezing is permanent within an epoch, so a whole epoch collapses to one
arrival step per cell. That map is an ordinary index image: playing it is moving a threshold through a palette.
A second map for thawing closes the season. All 2,000 consecutive seasons tried at E=1200 filled and emptied,
the slowest half-season finishing at step 321 of 600. Each epoch hashes its own 64-bit number, so there is
no stored horizon.

**Two limits found by looking.**

- Critters inverts the full field on every step. Raw states strobe the whole picture, so display needs the
  parity correction in `blockView`. Byte counts and the original tests did not reveal this.
- The linear field thins to a few repeated copies of its start just after large powers of two. It is exact
  and cheap, and it is a pattern generator more than a material.

Seasons are checked by sample and not proved to close for every epoch. A host must check for 65535 in either map.
[Frost over the cove](frost/) carries one growth season into an ordinary QFP2 painting. No artist has used it.

```sh
node --test experiments/state/*.test.mjs
node experiments/state/measure.mjs
```
