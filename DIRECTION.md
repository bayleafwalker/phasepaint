# A portable painting and its playback contract

[Next phase, research questions and progress checks](NEXT.md)

The next product test is an independent author adding a second painting to the browser and native player without changing either host, the tests or the build logic. The [Blood author](author/) now builds packs with up to 64 independent palette tracks for both players and the [album experiment](format/album.py) tests shared tiles. The Night Mail uses a separate shader. Neither demonstrates a general authoring format yet.

## Priorities

1. **One scene description.** Give each asset a version, dimensions, timebase, allowed operations, bounded counts, named materials and a few observable events. Compile to the current native commands and a browser reader. Preserve old packs as interoperability fixtures. Prove the second scene can be selected, sought, paused and switched at runtime. Reject unsupported features before allocation. Keep procedural shaders as separately reviewed code.
2. **Make errors visible.** Use the [native review](assurance/Review.md) and a small set of artist-selected landmarks. Check joint rigidity, occlusion order, direction, reflected phase, lit area and loop closure. Test frozen layers, reversed clocks and shifted masks. Add generated valid scenes and differential property tests against an independent scalar compositor. A clean parity result can still faithfully reproduce a wrong painting.
3. **Choose by measured cost.** Calculate the union of old and new sprite bounds, active palette spans and displacement dependencies. Compare tile damage against a full redraw, including clearing exposed pixels and upload overhead. Use a dense path when damage spreads. A single full surface is 4,953,600 bytes at 1720 × 720. Measure p95 and p99 with real display submissions and power over long idle periods. Compare identical pack readers before attributing gains to a language.
4. **Separate authoring quality from transport.** Keep coverage masks and palette indices exact. Try delta-coded spans, common tile dictionaries and seekable independently decoded groups on a bigger corpus. On the demo, recompressing the same filtered bytes gave 819,145 bytes for existing gzip and 890,907 / 816,980 / 725,117 for Zstandard levels 3 / 12 / 19. Reproduce with `gzip -dc blood-native/packs/demo.qfp.gz | zstd -q -19 -c | wc -c`. Use gzip as a baseline for comparing cold load, decoder footprint and peak memory. Consider [KTX2](https://www.khronos.org/ktx/) for GPU texture delivery separately from command storage.
5. **Keep the authoring loop reversible.** Score an agent by unseen tasks accepted within a budget, edits to repair, elapsed time and regressions. Use typed examples and compiler feedback from the [paired experiment](experiments/agent-trial/). Compare an agent with and without the kit on unfamiliar plates. Include malformed assets and compositing tasks. A repeat on the original exercises measures learnability of those exercises.

## Where to try learning

| Candidate | Editable output | Comparison and follow-up |
| --- | --- | --- |
| [SAM 2](https://github.com/facebookresearch/sam2) | Initial masks from point or box prompts on source art. Snap to connected palette regions at the final grid. | Compare with flood fill plus hand masks. Where do thin parts disappear, and which edits take the most time? |
| [CoTracker](https://github.com/facebookresearch/co-tracker) | Sparse tracks on a moving reference or a captured loop. Fit shared integer paths with pinned joints. | Compare against labelled landmarks through occlusion. Try pinning contacts where tracks separate or drift at wrap. |
| [RAFT](https://github.com/princeton-vl/RAFT) | Dense flow hypotheses for finding motion discontinuities. Cross-check forward and backward estimates. | Compare with exact authored offsets. A colour change can masquerade as motion. Avoid automatic pixel warps. |
| [LPIPS](https://github.com/richzhang/PerceptualSimilarity) or a compact ranking model | Shortlist surprising crops for review alongside exact edge, timing and mask failures. | Blind pairwise review of withheld art. Which crops help artists find defects while preserving deliberate accents? |

The [offline studio](studio/) runs these four methods on a lighthouse fixture. No model is included or required by the player. Keep weights and dataset permissions separate from the painting licence. Start with one region and one control. Track correction time and missed defects as the pipeline expands to unfamiliar scenes. Use the [research approach](NEXT.md#how-we-pursue-a-direction) to plan follow-up work.
