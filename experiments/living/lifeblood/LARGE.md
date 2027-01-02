# Large paintings in the browser and SDK

Sizes and answers are fixed by the [contract](../../../assurance/large/CONTRACT.md).
[large.mjs](large.mjs) reads LFB2 and LFD2 and holds nothing sized by the
canvas. The spans of a pose are sorted by address, so each sampled row is found
by binary search and no separate index is built.

## Drawing a view

`openPaintingFile(wasm, bytes)` gives every span painting, large or small, a
`view` method. All options have defaults.

```js
const rgba = painting.view({
  x, y, w, h,          // world rectangle, by default the whole painting
  columns, rows,       // output grid, by default w × h
  sample, phases,      // a sample number, or exact [n, d] pairs in clock order
  inks, hidden,        // packed 0xAABBGGRR, and a BigInt mask of clocks
  target               // optional RGBA8 buffer to write into
})
```

A view has at most 16,777,216 output pixels. `draw`, `drawPhases` and `patch`
give whole frames up to the same size and say to use `view` beyond it.

A large painting also has `project(sample, phases, inks, hidden, rectangle, target)`,
used by the SDK and the [player](../../../web/). With a `null` target it keeps
the last view, repaints the 8 × 8 blocks that a changed pose leaves or enters,
and returns `blocks` and `rects` for partial upload. A new view, ink or
`invalidate()` repaints everything.

## Measurements

`CHROME=… node bench-large.mjs 537bfa9` draws synthetic paintings of 33 layers
(8 static textures and 24 moving sprites) in headless Chromium 159 and compares
the earlier reader, which painted the whole canvas and then sampled it. Times
include `putImageData` and a one-pixel readback: median and p95 of 140 draws in
milliseconds, on a 16-thread machine with a load average of about 5.

| Painting and view | Before | After |
| --- | ---: | ---: |
| 1920 × 1080, fitted, playing | 3.6 / 3.9 | 1.3 / 2.3 |
| 1920 × 1080, fitted, full repaint | 3.2 / 3.8 | 2.3 / 2.6 |
| 1920 × 1080, detail, playing | 3.2 / 3.4 | 0.8 / 1.7 |
| 1920 × 1080, detail, panning | 3.2 / 3.3 | 1.9 / 2.3 |
| 4096 × 1024, fitted, playing | 4.9 / 5.6 | 0.6 / 1.1 |
| 4096 × 1024, detail, playing | 4.9 / 5.8 | 0.6 / 1.2 |
| 4096 × 1024, detail, panning | 5.2 / 6.7 | 1.7 / 1.9 |
| 200,000 × 900, detail, playing | refused | 0.4 / 0.9 |
| 200,000 × 900, detail, panning | refused | 1.2 / 1.7 |
| 65,537 × 65,535, fitted, full repaint | refused | 0.5 / 0.7 |
| 65,537 × 65,535, detail, panning | refused | 0.9 / 1.2 |

Fitted `street` and `limit` views are only 6 or 7 rows high and take under
0.1 ms. Page memory fell from 24 to 14 MiB at 1920 × 1080 and from 32 to 16 MiB
at 4096 × 1024. `area` used 17 MiB and `limit` 16 MiB. Opening takes 9 to
19 ms, against 7 ms before. LFB1 still uses the Blood reader and draws as before.

## Other choices tried

A heavier case had 1.4 million spans on 8192 × 4096. Redrawing it all took
4.8 ms at 1720 × 860 and 7.5 ms at 3440 × 1440, and a playing patch 0.2 to 0.4 ms.

| Choice | Result | Decision |
| --- | --- | --- |
| Partial repaint while playing | Table above; 0.4 against 8.1 ms in the heavy case | Kept |
| The same loop in a new Blood Wasm module | 4.0 and 6.9 ms against 4.8 and 7.5 ms; 0.8 against 1.4 ms zoomed 4× | Not kept: a second module to build, ship and verify for under 1 ms |
| Searching past spans that fall between output centres | 5.2 ms against 4.8 ms | Removed |
| Caching static layers for a held view | Patches already repaint only what moved | Not built. It would help a large moving layer over dense static art |
| Shifting the last frame while panning | The canvas is uploaded again either way; panning takes under 2.5 ms | Not built |
| WebGL2 instanced spans | A CPU draw fits a 60 Hz frame with room to spare | Not built or measured |

## Full-colour backgrounds

`openLarge` also opens [LFC1](../../../assurance/composite/CONTRACT.md): up to
256 layers over an opaque picture, drawn through the same views. The picture
has no single ink, so the first palette entry is ignored. `copyProgram` returns
the file as it was, and `remixProgram` refuses it. Opening one uses 4 bytes per
canvas pixel beyond the program.
