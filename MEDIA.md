# A living painting you can keep

**[Put a living painting on a website as easily as a photograph.](ULTRAWIDE.md)** Use the two-minute ultrawide challenge to test publishing effort, progressive playback, artistic preference and client energy.

[A living image worth keeping](LIVING-IMAGE.md) sets the artistic and preservation goals. The [local SDK](sdk/) records the implemented interface, ownership and current profile limits. The interface below describes the longer-term direction.

[Engineering direction](DIRECTION.md) · [Roadmap](ROADMAP.md) · [Delivery sequence](NEXT.md) · [Evidence](EVOLUTION.md)

An artist sends a harbour to a friend. The friend opens it offline, turns the light towards evening and follows a train into town. Years later another player can reconstruct the view from the same package and a handful of numbers.

Treat Phasepaint as a **procedural animated media format**. The publisher describes the painting and the rules that change it. The viewer evaluates a chosen instant and viewpoint. A self-hosted MP4 can also play from static files. The useful difference is what the viewer can still choose after the download.

## Four properties to develop independently

| Property | What the viewer gains | Where it runs out |
| --- | --- | --- |
| Duration | Run a finite score for days or seek straight to dusk. | Recurrence can be visible. New recordings, unbounded history and live inputs need additional data. |
| Space | Sample a whole world or spend the same output pixels on a single window. | A raster has finite detail. Some scenes need extra pages. Procedural detail costs work at draw time. |
| Host | Ask for pixels from a browser, a wallpaper, a game or an occasional picture-frame update. | Each host needs a compatible decoder and enough resources for the declared profile. |
| Distribution | Keep the scene on a static site, local disk or USB drive. | Offline restart needs the full dependency set and a compatible player. A warm tab alone proves less. |

For a reaction, speech, a film or a fixed twelve-second loop, offer conventional media. For a river whose currents, weather and light respond independently, deliver the choices. Compare against SVG for scalable drawing, Lottie and Rive for authored interaction, and custom shaders for procedural views. Evaluate how easily a second implementation can reproduce a view, how much code it must trust and what survives export.

## One rendering contract

The following is a proposed interface. Build on [Lifeblood's supplied phases](experiments/living/lifeblood/program.mjs) and the [Blood player](blood-native/). Keep a versioned description of binary layout, sampling, composition and errors alongside runnable fixtures so another implementation can read the work without the original toolchain.

```ts
type Ratio = readonly [bigint, bigint]
type Position = { elapsedNs: bigint } | { phases: Readonly<Record<string, Ratio>> }
type View = { x: Ratio, y: Ratio, width: Ratio, height: Ratio,
              outputWidth: number, outputHeight: number }
interface Decoder {
  open(source: Uint8Array, limits: Limits): Scene
  render(scene: Scene, at: Position, view: View, controls: Controls, into: Surface): void
  close(scene: Scene): void
}
```

- Bind names, defaults, parameter ranges and colour profile to the scene revision. Map elapsed nanoseconds through rational clock periods. Accept complete exact phases for arbitrary drivers. Specify wrap, held poses, clipping, pixel centres, rounding, alpha, row stride and output format. Keep pose selection in integers.
- The host resolves civil time, gestures, smoothing and live weather. Save resolved inputs for replay. A frame query reports event membership separately from persistent delivery. Stateful performances need a snapshot or recorded inputs for a reproducible seek.
- The caller owns the output. Bound retained storage and scratch space before drawing. For paged scenes, return missing ranges to the host before touching the surface. Keep the last good picture through cancellation, malformed input or resource exhaustion. Release retained resources on close.
- Use Blood for the reference decoder, a small C-compatible interface and Wasm. Compare accelerated paths with the reference. Exercise forward, reverse, discontinuous and repeated seeks, large times, exact boundaries, crop seams, unsupported profiles, truncated inputs and allocation limits. Compare exact RGBA where specified. Publish separate tolerances and landmark checks for floating-point procedural effects.

### Capabilities and trust

Give ordinary paintings a bounded, declarative profile. Validate dimensions, multiplication and offsets, expanded bytes, asset counts, work per draw and total memory against host limits before committing resources. Enforce limits during decompression too. Scene data cannot supply executable code or arbitrary network destinations.

Give [The Night Mail](experiments/giga/) a separate procedural profile. Its shader is part of a reviewed player build. A package can name a supported renderer and version with bounded parameters. An unknown identifier leads to a portable view, a poster or an explicit unsupported result. Never fetch and execute a shader, script or Wasm module named by an upload. Share the manifest, view request and fallback rules across profiles while retaining their different rendering costs.

## From studio to viewer

1. **Compile offline.** Rillpaint or Phasepaint Studio validates, compiles and previews each target. Keep the editable recovery archive and rights-restricted inputs separate from the public export.
2. **Publish a finite package.** Include a versioned manifest, profile requirements, world bounds, clocks, controls, event definitions, asset lengths and hashes, colour metadata, accessible description, poster and optional video. Address immutable assets by content. Publish the manifest after its dependencies. Retain the previous revision for open sessions.
3. **Share the player.** Pin a compatible, independently versioned runtime across paintings on one origin. For offline use, export the runtime, all required pages, licences and reference views together. Check a fresh process with networking disabled. Keep a documented migration path and an old fixture a future decoder can open.
4. **Serve static files.** Use kotona.app's existing static asset deployment. Trace which routes actually invoke a Worker. Consider a dedicated media domain and R2 as the collection grows. Keep small demos portable to Pages and ordinary HTTP servers. Recheck dated storage, request, bandwidth, compute and managed-minute terms before quoting a provider bill. Playback needs no per-viewer backend, transcoding job or inference service.

Offer three ways to share the same work.

| Surface | Experience |
| --- | --- |
| Conventional export | Still, GIF, APNG, MP4 or WebM for feeds and messaging. Record the chosen interval, viewpoint and controls so the author can repeat the export. |
| Embedded player | A proposed `<phasepaint-player>` element for kotona.app and Listening Room. Expose the same draw request to applications with their own render loop. Show a poster before activation, honour reduced motion, provide keyboard controls and pause offscreen. |
| Hosted iframe | Lazy, titled embed on an isolated origin without application cookies or parent authority. Start with minimal sandbox permissions. Constrain resource origins and validate any control messages. Keep a poster and direct link if embedding fails. |

Exercise the same package in a native wallpaper and dashboard, then a mobile surface, SDL texture, FFmpeg source and signage or picture frame. A slow display can sleep until the next visible change. A gallery can share immutable assets while each view keeps its own clocks and weather.

## Evidence already in the project

These are recorded runs with different workloads. None measures a complete cold visit to the deployed page.

| Study | Recorded result | Interpretation |
| --- | --- | --- |
| [The Passing Light](experiments/longform/) | 1,720 × 720, seven clocks. 890,875 bytes against 10,735,242 bytes for 384 lossless H.264 frames over 32 seconds. Process CPU 0.731 s and 2.095 s respectively. | 91.7% fewer bytes for this equal-pixel comparison, excluding the player. Software decode. A separate browser run measured 5.3 ms median Wasm/Canvas submission and 1.2 ms WebGL2 with one-pixel synchronization. Different timing boundaries. |
| [River Hours](experiments/river-cost/) | 320 × 180, five currents. The 12-second comparison used 941,236 bytes against 650,605 for lossy H.264 and 3,845,510 for RGB lossless. Loop CPU 248 µs/frame against 479 µs for lossy software decode to RGBA. | The short lossy video wins on bytes. The painting retains editable currents and lighting. Keep the [888,313-byte Sunlight build](blood-native/transport/PAGES.md) separate until its corresponding videos are measured. |
| [The Night Mail](experiments/giga/) | 68,800 × 28,800 world, up to 3,440 × 1,440 output. Historical RTX 3090 synchronized draws took 1.0 ms median for both fit and moving detail. All 400 views took 869.4 ms sequentially with framebuffer reuse. | The overview samples the entire world. Native detail covers 1/400. No image pyramid is fetched during navigation. The reported roughly 144 Hz on the workstation was a viewer observation. The timing run sampled pixels and omitted physical scanout. |
| [Board energy](experiments/limits/) | RTX 3090, virtual 144 Hz Wayland output. Paused 42.0 W, moving 52.6 W, eight passes 115.3 W. Moving added 10.6 W with paired SD 3.3 W across six pairs. | GPU board readings only. Whole-device, mobile and hardware video comparisons remain open. |
| [Motion paging](blood-native/transport/COSTS.md) | Four evictions added 513,143 repeat bytes. | Count revisits and cache pressure. A smaller initial transfer can cost more over a session. |

The Night Mail's 1,981,440,000 locations would take 7,925,760,000 bytes as one RGBA8 raster. A conventional pyramid halving both dimensions adds roughly a third, reaching 2.64 billion samples before compression. One maximum output colour surface takes 19,814,400 bytes. This is authored geometry evaluated locally. Neither figure estimates total GPU memory or compression of a photograph.

## Delivery model

Use decimal units. Sweep 1,000, 10,000, 100,000 and one million cold starts. For each run, vary dwell, bitrate, cache reuse, page misses and revisions. Show viewer transfer separately from origin misses and peak request rate.

| One million starts, 30 minutes each | Per start | Total |
| --- | ---: | ---: |
| Complete small package including runtime | 1 MB | 1 TB |
| Complete larger package including runtime | 10 MB | 10 TB |
| Cached 12-second loop at 2 Mbit/s, downloaded once | 3 MB | 3 TB |
| Continuous 2 Mbit/s for 1,800 seconds | 450 MB | 450 TB |

These are hypothetical payloads. Multiply seconds by Mbit/s and divide by eight for MB. The 10 MB case saves 97.78% against continuous delivery and costs over three times the cached loop. At an illustrative $0.001 per delivered minute, 30 million billable minutes would cost $30,000. Exclude unrelated page assets and price storage, requests, compute and egress separately. A cached loop can repeat all night without more traffic.

A thousand simultaneous 1 MB downloads transfer 1 GB. Divide by the arrival window to estimate throughput. A thousand continuous 2 Mbit/s streams sustain 2 Gbit/s. A thousand unique 1 MB scenes occupy 1 GB before shared assets, posters, fallbacks and retained revisions. Keep storage, burst capacity and sustained delivery separate.

## Playback and hosting benchmark

Use the lighthouse, the river and the train. Record a fixed view, a repeated route with reversals and a personalized session with changed weather and light. Compare fixed views against a cached short loop and a continuously encoded rendition. For navigation include a tiled panorama and record which interactions each alternative can reproduce.

| Question | Capture |
| --- | --- |
| What arrived? | Cold profile, warm reopen, second painting and revision change. Count transferred and decoded bytes by HTML, poster, manifest, player, Wasm, shader, scene and pages. Separate cache hits, origin requests, cancellations and refetches. |
| When did it move? | Measure navigation to poster, first correct frame and first visible change against progressive video. Record submit, GPU completion and presentation separately, with p50, p95, missed deadlines and seek stalls. |
| What survives disconnect? | Go offline after load, pan, seek and restart. Repeat with an incomplete cache, an evicted page and a corrupt update. Check the visible fallback and recovery. |
| How much work stays resident? | One scene and ten simultaneous scenes, visible, partly visible, hidden and resumed. Track peak process and GPU memory, shared resources, allocations, wakeups and release after close. |
| What does an hour cost the viewer? | Pair paused, animated and hardware-decoded video runs on the RTX workstation, an integrated-GPU laptop and the S25 Ultra. Verify decoder path. Match brightness, resolution, refresh, thermal state and content. Alternate run order, repeat and report whole-device Wh/hour and spread separately from board telemetry. |
| How fair is the comparison? | Pin source revision, controls, crop, duration, frame rate, encoder settings, colour conversion and runtime versions. Check exact frames for lossless runs. Compare H.264, AV1 and VP9 at matched visual quality with motion and edge review. Record containers such as WebM separately from codecs. |

At 12 draws/s a single full RGBA8 write costs `4 × width × height × 12` bytes/s. That gives 2.76 MB/s at 320 × 180, 59.44 at 1,720 × 720, 237.77 at 3,440 × 1,440 and 398.13 at 3,840 × 2,160. These are arithmetic estimates. Trace copies, texture uploads and compositing separately.

Use those traces to choose sparse repairs or dense GPU palette mapping, scale from the native art grid where appropriate, skip unchanged output and suspend hidden views. On constrained devices lower sampling frequency while deriving the next pose from the original clock. Check resumed frames against direct seeks. Publish per-device results with the package and benchmark instructions so a host can choose its own trade-offs.
