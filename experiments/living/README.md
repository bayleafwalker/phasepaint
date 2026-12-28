# Reed Light

[Open the scene lab](https://bayleafwalker.github.io/phasepaint/experiments/living/) or serve this directory on localhost. Scrub the two clocks, inspect the marker, solo the moving wick, change the ink, undo and save a local bundle. The timeline shows the fixture’s 15,811-tick joint period. Other imports use that same inspection window. The rectangles are a diagnostic fixture.

The [roadmap](../../ROADMAP.md) sets the longer-term tests. These first implementations cover each step.

| Month | Runnable scope |
| --- | --- |
| 1–3 | Strict bounded JSON, rectangular masks, RGB ink and independent integer clocks |
| 4–6 | Authored offset poses, seeded ripple coverage and ordered RGBA composition |
| 7–9 | Seekable event markers, reversible edits, layer solo and previous-tick onion skin |
| 10–12 | Single-scene JSON envelope with SHA-256 integrity check, landmark review and pixel replay across wraps and a late seek |

Run from this directory with Node 24. The browser test requires Playwright and Chromium.

```sh
export PLAYER="$(nix build ../..#blood --no-link --print-out-paths)/bin/phasepaint"
node --test *.test.mjs
CHROME=$(command -v chromium) node check.cjs
```

The native compiler evaluates a small scene offline. Pixels with identical visibility histories share one ramp. It places the fixture at the upper left of a 1720 × 720 plate, then tests native Blood output at thirteen ticks including one trillion. It requires a full first plate, disjoint animated coverage over all poses, a source at most 256 × 128, and periods up to 384. Events remain editor metadata. The browser opens .living bundles. The native player consumes compiled QFP. General assets, arbitrary overlapping tracks, multi-scene archives and viewer persistence remain roadmap work. A digest detects accidental changes and conveys no trust in an author.
