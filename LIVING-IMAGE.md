# A living image worth keeping

Use the [ultrawide publishing challenge](ULTRAWIDE.md) to judge whether a site owner can share the work in a few lines.

[Roadmap](ROADMAP.md) · [Lifeblood SDK](sdk/) · [Hosting and playback](MEDIA.md) · [Delivery sequence](NEXT.md)

**Make receiving a living painting in 2040 as ordinary as receiving a photograph today.** The most interesting question is whether an artist can send a small piece of a world to a stranger whose application knows nothing about that particular world.

Someone should be able to keep the work, visit a previously unseen room years later and pass it to another viewer after the original studio and service have disappeared. Preserve the decisions that give the work meaning. A day, a viewpoint, a wind direction or a train timetable may matter more than a recording of one visit.

## What we have to earn

Treat the gap in distribution and authoring as a hypothesis. Make no broad invention claim about palette cycling, multiple clocks, programmable graphics, interactive animation, long duration or large canvases. Use the following comparisons to find where an existing representation would serve the artist as well. These are research questions, not standards conformance findings.

| Comparison | Give both implementations the same task |
| --- | --- |
| GIF, APNG, animated WebP and cached video | Deliver a short cut, then ask for another season. Measure what must be resent and what the viewer can change. |
| [SVG and SMIL](https://www.w3.org/Consortium/Offices/Presentations/SVG/anim/slide7-0.htm), Lottie and Rive | Bind a tide, a timetable and a gesture. Seek backwards, switch applications and record what requires a custom adapter. |
| [Interactive Shader Format](https://docs.isf.video/using_isf.html), Skia and SkSL | Give a host the train view with declared controls. Compare executable trust, persistent buffers, reproducibility after a cold seek, resource accounting and the effort to author a second painting. |
| JPEG 2000, tile pyramids and panoramic viewers | Follow the same zoom path. Count fetched and retained detail, border dependencies and camera stalls. |
| OpenUSD and game engines | Recreate an inhabited harbour. Count runtime dependencies, custom code, authoring time and the work of transferring it to a new host. |
| [Earlier browser palette work](https://www.effectgames.com/effect/article-Old_School_Color_Cycling_with_HTML5.html) | Document the prior practice and attribute it. Use original paintings and controls for implementation and benchmarks. |

**Take ISF seriously.** Express the same original panoramic view as an ISF effect and an explicitly state-free variant. Test both with and without retained buffers. Compare joining in the middle, evaluating a distant reflection alone, and setting inputs in another host. Document where a shader and its metadata already suffice. The Night Mail currently belongs to the reviewed extension category. Its success alone supplies no evidence that third parties need another format.

## A world as an addressable image

Define a point as `P(x, y, sample, phases, parameters) → RGBA`. Define a view by the media revision, world rectangle, output grid, sample and resolved overrides. A host maps civil time or live inputs into those values. Preserve the calendar, location and timezone rules needed to reproduce an authored date, or record the resolved values. Stateful tracks need a declared snapshot and replay policy. Keep that requirement visible in capability discovery.

| Independent choice | Example request | Evidence to collect |
| --- | --- | --- |
| Space | Show an upstairs window, then its reflection alone. | Compare overlapping pixel centres. List offscreen dependencies and bytes fetched. |
| Time | Show the harbour at midnight, 04:32 and next Thursday, in reverse order. | Reopen with empty caches and no playback history. Compare pixels and event membership. |
| Variation | Hold the tide while the sun moves. Change window occupancy without repainting water. | Check bindings, defaults, correlation and indirect effects on reflected light. |
| Presentation | Send the same moment to a 32 × 32 display and an ultrawide viewport. | Verify sampling and disclose which details or colour capabilities each profile loses. |

## Works to make

1. **The lake house.** Send a calendar card as one attachment. Smoke follows the wind. Footprints accumulate on an authored schedule, the lake freezes and thaws and visitors arrive on Christmas Eve. Reopen in June, cross a leap day and recover the same evening without a server. Give the author a calendar editor and a way to inspect rare events.
2. **An inhabited town.** Let viewers discover ordinary lives, markets and ships across seasons. Build a second panorama with a different artist and no shader edits. Combine painted tiles, bounded materials, lights, independently timed people and reflections. Use a third work to identify reusable operations before expanding the language. Keep navigation open-ended. Record what visitors return to see.
3. **Listening Room.** Deliver the landscape and a shared clock independently of the audio service. Let a television, browser and wall display choose separate views and motion preferences. Disconnect the service and verify the retained visual score still works. Define the fallback for every missing control.
4. **An editable generated harbour.** Preserve sky, tide, wind, shelter, reflection ownership, lighting, occupancy and traffic as typed controls. Show which decisions came from segmentation or generation and which were painted. Keep corrected boundaries through regeneration. Compare editing a relationship with producing a fresh sequence.

## Investment order

| Priority | Deliverable |
| --- | --- |
| 1 · Portable bounded media | Give implementers versioned bytes, validation rules, resource ceilings, reference vectors and explicit capability discovery. |
| 2 · Artist tooling | Make maps, relationships, clocks, visibility, calendar events and spatial dependencies editable and previewable without shader programming. |
| 3 · Independent decoding | Supply a specification-only implementation brief and blinded fixtures. Compare against Lifeblood after the decoder is written. |
| 4 · Spatial scheduling | Ask when a visible pixel can next change. Propagate bounds through masks, transforms, weather and remote reflections. |
| 5 · Embedding | Keep the browser and Linux hosts usable throughout. Make host replacement a routine regression check. |
| 6 · Motion compilation | Continue the waterfall and transport work. Score editable recurrence, long-term coherence and payload alongside fixed-cut video. |
| 7 · Other backends | Follow demonstrated host constraints. Prioritize Linux ARM64 and Android energy before wider platform packaging. |
| 8 · Hosting | Use ordinary static files. Add range providers and dedicated infrastructure only where measured delivery needs them. |

### Cost as part of the work

Have the compiler report maxima for decoded storage, working surfaces, poses, span operations, source writes, material evaluations per output pixel, dependency fan-out and retained history. Recompute the declaration from validated sections before trusting it. Include output size and host scratch buffers in the decision. Let a host compare full and reduced representations and show authors how one brush stroke changed the budget. Corrupt a declaration, remove a reflection dependency and add an oversized expansion to exercise the checks.

For the current span profile, sum the maximum span count and maximum covered length of each layer independently. Add the background clear to source writes. These bounds may overestimate when poses cannot coincide. They exclude output copies, indexing, event work, decoder memory and the GPU. Extend the accounting to tiled access and bounded materials before offering a whole-scene guarantee.

### Sleeping through invisible motion

Distinguish a visual deadline from a deadline that includes events. Examine every reachable pose, including any that could enter an empty view. Work backwards from reflection receivers to source regions. Wake immediately on changed controls, camera, bindings or assets. For opaque extensions with unknown dependencies assume every sample may change. Test each proposed sleep against playback at every intervening sample, including wrap, reverse clocks, hidden views and a cold resume.

## Embedding delivery

Keep these workstreams in one repository. Versions below describe development objectives. The [SDK status](sdk/) records what runs.

| Destination | Useful outcome and verification |
| --- | --- |
| Lifeblood SDK 0.1 | One shared Blood source package, callable C library and Wasm bindings. Embed North Mole in a tiny HTML page and an unrelated windowless C application. Document borrowed buffers and caller-owned destinations. |
| Phasepaint media 0.2 | Discover indexed and layered programs from bytes, retain old readers and expose named clocks, typed controls and limits. Open the lighthouse, River Hours and North Mole through the same author-facing workflow. |
| Spatial embedding 0.3 | Reproduce an arbitrary room in browser WebGL2 and native GLES3. Include different output densities, fractional scales, context recovery and reflections originating outside the viewport. |
| Portable spatial media 0.4 | Mix procedural, tiled raster and layer sections through an indexed dependency map. Make local and range-based reads interchangeable host services. Deliver a second panorama without changing host code. |
| SDK 1.0 | Publish stable specification and ABI, reproducible packages, migration rules, external conformance results, platform builds and independent examples. Keep earlier media readable. |

Track provisional budgets for 32 KiB core Wasm, 12 KiB compressed core JS, 25 KiB compressed component code excluding Wasm, 16 independent small instances, caller-supplied steady-state output without allocations, zero core network calls and no hidden draws. Record actual distributions and hardware. A budget is a design input, never a measured result by itself.

## Evidence that matters

- **Independent decoder.** Give another implementer only the public specification and fixtures. Shared Blood code across hosts demonstrates interoperability within one implementation family.
- **Independent artwork.** Have an artist publish an ambitious piece without programming a new renderer. Record the steps requiring engineering help.
- **Host replacement.** Retain bytes and request only. Render offline in a fresh process, change output size and repeat in the opposite direction. Include malformed data, ownership and recovery.
- **Predictability.** Compare computed limits to measured peak memory and counted operations. Record missing cost categories and what lower-cost playback changes.
- **Direct access.** Pick an unseen place and time, including a crop containing only reflected light. Record what must be loaded or replayed.
- **A reason to return.** Invite people to keep a painting. Ask which moments they sought out again and which changes they noticed unprompted. Distinguish artistic interest from technical curiosity. Keep feedback voluntary.

Use the evidence to choose the next improvement. A stronger existing format may become a useful import, export or execution path. Preserve the long-term promise that a future decoder can reconstruct a work from its published specification, media and declared capabilities alone.

## Evidence from the embedding work

A [specification-only reader](sdk/independent/) matched the Blood renderer on 384 requested views and their event lists, including Last Ferry, held back from the implementer. This was an agent in the same project. External implementation remains an independent test. [Hestvik](sdk/panorama/) demonstrates panoramic data with a bounded interpreter. Its author still used code to draw the scene. [The Last Crossing](sdk/study/) measures one static deployment against three video deliveries. [The Cobalt Hour](studio/ember/) tests whether native-detail firelight can cross the original player's spatial limits using synchronized tiles.

Next, measure tile residency and redraw work beside an artist's timeline, test the portable panorama on an independently written native reader and compare a full day of authored change on mobile hardware. Retain the single-package experience for a viewer even when the offline compiler divides a work across multiple surfaces.
