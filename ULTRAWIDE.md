# Put a living painting on a website as easily as a photograph

## Recorded scenery and recorded behaviour

Use the [minute controls and blind review](sdk/study/MINUTE.md) on the forest and hearth at 3840 × 2160. Retain the full ground and exact edition identity. Generate silent H.264, VP9 and AV1 from identical samples, record colour conversion and sweep quality settings over the entire minute. Compare matched playback sizes, rates, loop seams and early exits. Show blinded pairs including leaf edges, wet highlights, log occlusion and fleeting sparks. Record preference and indistinguishable pairs alongside pixel and perceptual scores. Label unmatched settings separately.

On desktop, integrated graphics and a physical phone, confirm the active decoder and measure paused and playing power in paired runs at fixed brightness and refresh. Record total device energy separately from GPU board readings. Compare cached loops with cached loops. Treat an evolving evening as a separate task. Capture request bytes at 5, 15, 30 and 60 seconds, first motion, memory, presented frames, missed deadlines and work while hidden. The [published repeat](https://kotona.app/notes/where-the-raindrop-lands/) supplies size controls only.

[The living image](LIVING-IMAGE.md) · [SDK](sdk/) · [Static gallery](web/exhibit/) · [Hosting measurements](MEDIA.md)

A publisher should be able to copy an artwork and poster into a static directory, reference a shared player and leave. The browser supplies the display and the artist supplies the choices. Keep codec ladders, an application backend, third-party accounts and per-viewer infrastructure optional.
See [the measured harbour cut](sdk/study/) for local browser delivery, native render, software decoding and separate board measurements. The full-day extension and external review remain open.


## The two-minute ultrawide challenge

Give an artist one 3,440 × 1,440 harbour. Direct 120 seconds of water, clouds, changing light, reflections, a train or ship crossing and small human gestures. Let the activity continue naturally through the cut. Review the lights, depth, silhouettes and continuity at fit and close range. Five repetitions of the existing 24-second train sequence would miss the artistic brief.

Record a canonical camera, time and input trace. From the same finished work make four deliveries. Keep the master pixels, encode settings, durations, poster, start point and colour conversion reproducible. Allow each medium its best practical configuration.

1. **Progressive H.264.** Start with a fast-start MP4 and poster on a range-capable static origin such as R2. Include a mobile rendition if justified by actual device behaviour.
2. **AV1.** Choose settings at comparable perceived quality and list where a fallback or software decoder was required.
3. **Adaptive HLS.** Include playlists, all renditions, player dependencies, segment boundaries and cache behaviour. Record the circumstances where adaptation helps.
4. **Phasepaint.** Include HTML, poster, decoder, Wasm, trusted extensions and all artwork. Measure a complete package, progressive editions and reuse on another painting.

A cached short loop is a useful additional control. Compare equivalent fixed cuts for delivery. Compare interactive tasks separately. Never price a 14 KB fragment shader as a complete picture or compare two different artworks as a codec win.

| Question | Record for each delivery |
| --- | --- |
| What did the reader wait for? | Cold and warm start to first visible frame and first visible motion, bytes actually transferred at 5, 15, 30 and 120 seconds, prefetch and abandoned requests. |
| What did the publisher maintain? | Hosted bytes across all variants, cache policy, requests, worker invocations, services, configuration, integration lines and elapsed deployment time. |
| What did the device do? | CPU and GPU time, frame deadlines, process and graphics memory, verified decoder path, desktop and mobile whole-device energy at matched brightness, refresh and perceived quality. |
| Can a reader keep it? | Disconnect during each stage, after completion and on fresh offline reopen. Seek a previously unseen room and time. Record available controls, missing detail and fallback. |
| Can an artist revise it? | Change one current, hold a vehicle while water moves, change illumination and drive local time. Count authoring work, files rebuilt and bytes invalidated. Record which relationships the artwork actually exposes. |
| Would somebody choose it? | Blind review of comparable cuts, followed by open interaction. Record preference, defects and voluntary returns. Ask an unfamiliar publisher to embed it on an ordinary site without help. |

Extend to a day with a timetable and independent illumination. Check ten-minute and twelve-hour visits, a night edition and a higher-density display. Report the native sampling ceiling, available painted detail and scaling separately. Keep hardware-decoded video as the energy control. Investigate sustained power differences before recommending an always-on display.

## Useful at every stage

On Workers Static Assets, design for whole objects. [Cloudflare's range behaviour](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) returns a complete asset for a range request, and the [per-file limit](https://developers.cloudflare.com/workers/platform/limits/) is 25 MiB. Keep optional sections independently fetchable by content hash. A self-contained download can collect the same sections into a local archive. A range-capable host can also use the package directory.

| Stage | Illustrative incremental allowance | When to fetch |
| --- | ---: | --- |
| Poster | 50 KB | Page preview, reduced motion or unsupported runtime |
| Base | 300 KB | Visible painting |
| Primary motion | 200 KB | Water and light can start |
| Secondary motion | 500 KB | Sustained viewing or explicit interest |
| Spatial detail | 2 MB | Close inspection or fullscreen |
| Extended weather and events | 5 MB | Explicit choice or archive download |

These are alternative planning envelopes. The first three rows total **550 KB before runtime**. For a strict 500 KB all-in start, reserve 50 KB for the poster, 64 KB for the player, 240 KB for base, 136 KB for motion and 10 KB for markup and metadata. The table with all options totals 8.05 MB before runtime and fits the proposed 10 MB elaborate edition. Keep the ordinary complete edition within 5 MB where practical.

The base must remain a valid moving painting by itself. Keep the current edition visible until the incoming data is validated and ready at the same sample. Preserve controls, cancel stale loads and offer retry. Test missing, delayed, corrupted and incompatible upgrades. The [North Mole element](sdk/index.html) now demonstrates a whole-edition replacement triggered by reader interest. The next step is independently verified additions with shared data, explicit dependencies and no duplicate base transfer.

## Numbers to test

The estimates below are planning inputs, never measured encodes. Decimal MB and TB.

| Delivery | Estimated two-minute size | Example at 100,000 complete downloads |
| --- | ---: | ---: |
| H.264 | 120–210 MB | 150 MB gives 15 TB |
| VP9 | 60–120 MB | 90 MB gives 9 TB |
| AV1 | 45–90 MB | 60 MB gives 6 TB |
| Elaborate painting | 10 MB | 1 TB |
| Smaller paintings | 2 MB or 1 MB | 200 GB or 100 GB |

Transfer savings do not imply an equal invoice saving. Measure complete and abandoned transfers independently. At 5 Mbit/s, 1 MB takes 1.6 seconds and 5 MB takes 8 seconds before overhead. Five seconds at that video rate represents 3.125 MB. A 75 MB video can start before its full 120-second transfer finishes. Replay at 1, 5, 10, 50 and 100 Mbit/s with latency, cold caches and early exits.

Aim for at most ten integration lines, a reusable runtime within 64 KB compressed, zero required requests after complete load and zero required application services. Check browser and native agreement, actual offline behaviour and energy against hardware video. These are engineering targets. An artist's preference and an unfamiliar publisher's experience carry equal weight with the byte counts.
