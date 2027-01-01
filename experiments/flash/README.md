# Flash bound

How many opposing luminance swings can any pixel make within one second, at **any** moment a painting can reach?
Video tools sample a recording. An LFB1 painting on its own clocks has a finite joint period, so every
window can be counted. [Definitions](DEFINITION.md) · [analysis](flash.mjs) · [report](report.mjs)

More than six transitions, three full flashes, fails a pixel. All tracked LFB1 paintings at 144 samples per second:

| Painting | Joint period | Most transitions | Pixels failing at once / ever | Structural bound: most / pixels flagged |
| --- | ---: | ---: | ---: | ---: |
| North Mole (two copies) | 2,880 | 2 | 0 / 0 | 2 / 0 |
| Reed Light | 189,732 | 1 | 0 / 0 | 1 / 0 |
| The Last Collection | 35,136 | 4 | 0 / 0 | 5 / 0 |
| Letter 357 | 1,152 | 4 | 0 / 0 | 8 / 95 |
| Last Ferry | 17,280 | 5 | 0 / 0 | 7 / 11 |
| **Glasswater** and Gate Watch demo | 5,184 | **8** | **3 / 5** | 10 / 235 |
| **Gate Watch** moon and warning | 5,184 | **7** | **3 / 6** | 10 / 235 |

**What was found.** In Glasswater the egret's wing passes in front of the ferry at the same five pixels, on a separate clock.
Hold either clock at any of its poses and no pixel exceeds six transitions. Together they pass the limit
in 528 of 5,184 window starts. Gate Watch reuses this scene.
Five isolated pixels of 15,360 are a tiny area, and WCAG also weighs area. This is a place to look, not a verdict.

**The structural bound** counts coverage changes per clock and ignores ink, so it holds for any recolouring.
It clears four of the ten files outright and flags at most 1.6% of a painting's pixels, tight enough to shortlist pixels for
the exact count. The bound itself never uses the joint period, so it could serve paintings too long to enumerate.
`analyse` computes both and does not yet offer it alone.

## Limits

- Default clocks only. A host that drives phases itself can flash a still painting.
- LFB1 only. QFP palettes, displacement and chance events are not covered, nor is the long-form study.
- No red-flash, pattern, adjacent-area or viewing-distance test, and no display response. **This is not a safety certificate.**
- The exact count refuses joint periods above 4,000,000 samples.

An early version misread layers with more than 32 poses and reported different failing pixels. Synthetic programs did
not reveal it; frames from the shipped renderer did. `renderer.test.mjs` keeps that comparison.

```sh
node --test experiments/flash/*.test.mjs
node experiments/flash/report.mjs experiments/living/crossing/glasswater.qfp.gz
```
