# A portable painting and its playback contract

[Portable living images](LIVING-IMAGE.md) anchor the engineering choices. Keep Phaseblood and its Lifeblood timing core callable independently of the artist tools and display hosts. Treat a second implementation written from the specification as stronger evidence than two bindings sharing the same interpreter.

[Architecture](ARCHITECTURE.md) · [Delivery sequence](NEXT.md) · [Feature roadmap](ROADMAP.md)

**Aim for the best version of the feature we can deliver now.** Start from the experience an artist or viewer wants. Follow it through real use, fix friction and carry useful research into the working tools. Let the experience evolve as the work reveals better options. Keep progress visible in the painting and the product.

An independent artist should be able to add a painting to the collection, revise it and play it on both hosts without changing either player or its build. The [palette compiler written in Blood](author/) supports up to 64 independent palette tracks. The [map compiler](studio/maps/) produces portable weather and motion layers. The Night Mail still uses a separate shader. The next opportunity is to bring these capabilities together in the artist's workflow.

## Where a change belongs

Start with the [current source boundaries](ARCHITECTURE.md#what-runs-today). Keep the temporal result reproducible even when the host pauses, the renderer changes or a presentation revisits an earlier slide.

- **Lifeblood** resolves the validated timing description and a sample or absolute turns into pose choices and active events. Seeking to the same inputs must give the same answer in either direction. A change to sampling or event windows needs exact boundary cases.
- **Phaseblood** owns program validation, indexing, paint, resource limits and rendering backends. It can reuse previous work when drawing. A different sequence of redraws must still yield the same pixels for the same program, turns and inks.
- **Hosts** own input filtering, scheduling, presentation and event delivery. Keep journals outside evaluation. A slide change can preserve the crossing while changing the crop. A player can skip a draw and still need to process an event entry.

Use the [implementation queue](NEXT.md#separate-temporal-evaluation-from-drawing) to separate these responsibilities within the existing builds. Preserve the format and host interfaces while changing the internal code.

Keep a working scene when a replacement fails. Each new render path should document its supported inputs and compare them with the reference at identical phases.

## A painting as portable media

Make the smallest useful operation a [request for a view](MEDIA.md#one-rendering-contract). Give the decoder scene data, exact phases or elapsed time, a world rectangle, output dimensions and resolved controls. Keep networking, scheduling, playback history and UI in the host. A Blood reference implementation and a versioned specification should let independent native and browser players agree on the result.

Share discovery, resource limits and fallback behaviour across declarative paintings and reviewed procedural renderers. Test the distinction by opening the same export from a static site and an offline archive, then reconstructing a saved viewpoint in a fresh process.

## Priorities

1. **One scene description.** Give each asset a version, dimensions, timebase, allowed operations, bounded counts, named materials and a few observable events. Compile to the current native commands and a browser reader. Preserve old packs as interoperability fixtures. Let users select, seek, pause and switch scenes at runtime without losing their current work. Reject unsupported features before allocation. Keep procedural shaders as separately reviewed code.
2. **Make errors visible.** Use the [native review](assurance/Review.md) and a small set of artist-selected landmarks. Check joint rigidity, occlusion order, direction, reflected phase, lit area and loop closure. Test frozen layers, reversed clocks and shifted masks. Add generated valid scenes and differential property tests against an independent scalar compositor. A clean parity result can still faithfully reproduce a wrong painting.
3. **Choose by measured cost.** Calculate the union of old and new sprite bounds, active palette spans and displacement dependencies. Compare tile damage against a full redraw, including clearing exposed pixels and upload overhead. Use a dense path when damage spreads. A single full surface is 4,953,600 bytes at 1720 × 720. Measure p95 and p99 with real display submissions and power over long idle periods. Compare identical pack readers before attributing gains to a language.
4. **Separate authoring quality from transport.** Keep coverage masks and palette indices exact. Try delta-coded spans, common tile dictionaries and seekable independently decoded groups on a bigger corpus. On the demo, recompressing the same filtered bytes gave 819,145 bytes for existing gzip and 890,907 / 816,980 / 725,117 for Zstandard levels 3 / 12 / 19. Reproduce with `gzip -dc blood-native/packs/demo.qfp.gz | zstd -q -19 -c | wc -c`. Use gzip as a baseline for comparing cold load, decoder footprint and peak memory. Consider [KTX2](https://www.khronos.org/ktx/) for GPU texture delivery separately from command storage.
5. **Keep the authoring loop reversible.** Score an agent by unseen tasks accepted within a budget, edits to repair, elapsed time and regressions. Use typed examples and compiler feedback from the [paired experiment](experiments/agent-trial/). Compare an agent with and without the kit on unfamiliar plates. Include malformed assets and compositing tasks. A repeat on the original exercises measures learnability of those exercises.

## Model-assisted editing

| Method | What the artist can edit | How to improve it |
| --- | --- | --- |
| [SAM 2](https://github.com/facebookresearch/sam2) | Initial masks from point or box prompts on source art. Snap to connected palette regions at the final grid. | Compare with flood fill plus hand masks. Where do thin parts disappear, and which edits take the most time? |
| [CoTracker](https://github.com/facebookresearch/co-tracker) | Sparse tracks on a moving reference or a captured loop. Fit shared integer paths with pinned joints. | Compare against labelled landmarks through occlusion. Try pinning contacts where tracks separate or drift at wrap. |
| [RAFT](https://github.com/princeton-vl/RAFT) | Dense flow hypotheses for finding motion discontinuities. Cross-check forward and backward estimates. | Compare with exact authored offsets. A colour change can masquerade as motion. Avoid automatic pixel warps. |
| [LPIPS](https://github.com/richzhang/PerceptualSimilarity) or a compact ranking model | Shortlist surprising crops for review alongside exact edge, timing and mask failures. | Blind pairwise review of withheld art. Which crops help artists find defects while preserving deliberate accents? |

The [offline studio](studio/) runs these four methods on a lighthouse fixture. No model is included or required by the player. Keep weights and dataset permissions separate from the painting licence. Track correction time and missed defects as the pipeline expands to unfamiliar scenes. Use the [delivery approach](NEXT.md#how-we-pursue-a-direction) to plan follow-up work.
