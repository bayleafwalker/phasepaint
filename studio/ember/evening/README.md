# The Last Coal

A three-hour, seekable 3840 × 2160 painting. The nine compressed tiles come unchanged from [The Cobalt Hour](../README.md). The first second matches that painting. Over the evening the left flames go out, three pieces of timber break up, and the exposed coals fade to a cold grate. The last sample holds until the viewer chooses Replay.

This is a local adaptation of Fastily's [Fireplace 1](https://commons.wikimedia.org/wiki/File:Fireplace_1_2021-02-14.webm). The artwork, maps and poster carry [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The builder retains the credits and adds a change notice. The renderer is separately licensed.

## Run locally

From the repository root, use the SDK toolchain with Blood, Clang, Python with NumPy and SciPy, Node 24 and Chromium. D is an existing Cobalt Hour build with its uncompressed tiles, inventory and site. OUT is a separate scratch directory. The source recording is unnecessary for this step.

```sh
bash studio/ember/evening/build.sh "$D" "$OUT"
python3 -m http.server 8080 --bind 127.0.0.1 --directory "$OUT/site"
```

Open [the fire](http://127.0.0.1:8080/) or start [two hours and five minutes in](http://127.0.0.1:8080/?sample=450000). Direct links and reduced motion open paused. Clicking a chapter or dragging the time control pauses at the requested position. Playback stops advancing while the tab or painting is hidden. After the initial load every instant is available offline. A fresh offline visit still needs the site files.

For a headless render or verification run, use the original print and new output directories together.

```sh
"$OUT/coal" "$D" "$OUT/fuel.bin" 450000 > "$OUT/embers.rgba"
sh sdk/tiles/build.sh
node studio/ember/evening/check.mjs "$D" "$OUT"
node studio/ember/evening/bench.mjs "$OUT"
```

## Direct the fire

Open **Direct the fire** and hold the fuel while the air keeps moving. The age slider chooses a stage of the burn independently of the five motion clocks. Release the hold to follow the current playhead again. The four percentage controls preserve the timing of the authored events.

| Control | Effect at zero | Effect at 100 |
| --- | --- | --- |
| Timber fall | Keep each exposed fragment in place | Settle through the full authored distance |
| Ember light | Reveal ash in place of the hot core | Follow the recorded grain through its authored heating and cooling |
| Wall glow | Remove the bounce contribution | Use the full reflected light map as the hearth cools |
| Sparks | Reveal the underlying image | Draw the entire ordered spark layer |

**Bookmark this moment** pauses and writes a fragment such as [the held fire](http://127.0.0.1:8080/#v1.fb8e974a.345678,4350,25,90,54,0). After the version and eight lowercase hex digits of the FC01 checksum, the fields are sample, age, timber fall, ember light, wall glow and sparks. Sample is 0–648000, age is 0–10800 seconds or a dash to follow playback, and the remaining fields are 0–100. Use canonical unsigned decimal numbers. This identifies the fuel and its parent edition for accidental mixups. CRC32 provides no authenticity guarantee.

The same Blood routine parses the fragment in the browser and the native binary. Both compute the picture directly, including when a held flame is requested at the time normally reserved for ash. Changing a material control invalidates any partially prepared bed. A spark-only edit leaves the bed intact. These master controls apply across the whole painting. The optional timber map adds a separate set of controls for each log.

A machine with only the static media, Python and a compatible native binary can reopen the moment. The helper validates the nine PP01 files and FC01, stages bounded transport bytes in a temporary directory, and lets Blood expand the span deltas. The native reader checks the expanded plate CRC before drawing. It never needs the source recording, original LFB files, browser or network.

```sh
python3 -B studio/ember/evening/offline.py "$OUT/site" "$OUT/coal" '#v1.fb8e974a.345678,4350,25,90,54,0' > "$OUT/saved.rgba"
python3 -B studio/ember/evening/check_offline.py "$D" "$OUT"
```

The check accepts an optional third path to a prior unedited build. Ten static exports matched direct native draws, six default frames matched the prior build, and twenty invalid inputs were rejected. The browser test exercises offline edits, bookmark restoration and rejecting a mismatched edition. Native and Wasm share Blood, so this is cross-host evidence only.

## Follow a falling ember

[Open three independently lit logs](http://127.0.0.1:8080/#v2.61e539eb.327000,5500,100,100,100,100,100,100,100,50,80,85,70,100,100). Uncheck **Hold the fuel** to let the wood burn down. The left rear, right and front diagonal logs each have a fall distance, ember strength and reflected light percentage. Each percentage multiplies the corresponding master setting. The reflected light control changes how strongly the log lights nearby surfaces. Disabling **Let each log cast its own light** returns to the original lighting model.

The optional owners.gz expands to OW01, the four checksum bytes of its parent FC01, a 960 × 540 row-major grid of bytes, and a little-endian CRC32 of all preceding bytes. The table uses 0 for ground or loose coals and 1, 2 and 3 for the logs in panel order. Nonzero entries must agree with the fracture mask. It adds 2,496 compressed bytes and leaves all four fuel planes unchanged. A v2 fragment uses the OW01 checksum and appends nine integers to the previous six values, in panel order. Old fragments still refer to FC01. A missing or damaged map leaves v1 available and prevents v2 restoration.

For each material cell Blood computes the fall distance at the requested second, rounds the displaced centre to the nearest four-pixel row and resolves overlaps before spreading light. A dark surface blocks an emitter behind it. The field uses two horizontal and vertical box passes with a 16-cell radius and zero outside the painting. Each pass divides by 33 with integer truncation. Light on wood is sampled at its landing position. Exposed masonry uses the light at the original position. This is a bounded artistic approximation. It has no ray tracing, and a landing can change light cells in four-pixel steps.

At a fixed sample and age, editing only a log invalidates its original extent, every possible landing and 32 cells of surrounding light. Blood reads falling fragments from above the rectangle and rebuilds the light field with another 32 cells of padding for the two blur passes. It clips the wall, wood, frame copy and flame spans to the destination rectangle. Blending a translucent spark again outside that boundary would brighten an unchanged pixel. A change to time or spark strength requires a full composition. A log edit discards any unfinished work on the next second.

Run `node studio/ember/evening/bench-edits.mjs OLD OUT` with the build from 946acf2 and the current build. Both use the same media. The test alternates draw order and compares every RGBA byte on all 162 requests including warmups. These are local Node/Wasm timings for 48 measured edits per log at sample 327000 with sparks at 45%. Other video work was active. Times exclude Canvas and display.

| Log | Output copied | Padded field | Previous median → current (ms) | Previous p95 → current (ms) |
| --- | ---: | ---: | ---: | ---: |
| Left rear | 21.58% | 31.02% | 52.39 → 40.38 | 64.13 → 50.66 |
| Right | 19.90% | 27.05% | 42.49 → 30.39 | 51.86 → 36.67 |
| Front diagonal | 20.46% | 26.62% | 48.24 → 39.40 | 59.56 → 52.41 |

The field percentage counts cells in the padded rectangle. Source reads may reach farther. The separate edit suite compares retained frames with full draws through seeks, staging, overlapping changes and translucent sparks. Each setting also has a fresh native comparison.

```sh
python3 -B studio/ember/evening/light_check.py "$D" "$OUT"
node studio/ember/evening/check-logs.mjs "$D" "$OUT"
node studio/ember/evening/check.mjs "$D" "$OUT"
python3 -B studio/ember/evening/check_offline.py "$D" "$OUT"
```

The independent NumPy reconstruction matched 35 complete incident fields including overlapping and clipped fragments. The full browser test exercises real controls at a 390-pixel viewport, bookmark changes and damaged ownership data. Thirteen fresh offline exports matched full native draws, and 34 negative cases were rejected. The whole site was 12,232,492 bytes. Loading the map brought Wasm linear memory to 213,385,216 bytes. The specialised hearth module was 34,246 bytes. Its size is separate from the common media decoder.

## How time reaches the pixels

The input is an integer sample from 0 through 648,000 inclusive at 60 samples per second. The five original phase clocks still select poses independently. A second coordinate, the whole second of the burn, controls the fuel. It has no wrap. A fresh process computes both from the same number.

The authoring script reconstructs the timber ownership mask using the same grain and occlusion order as the original drawing. It authors four 960 × 540 byte planes. A cell describes four by four source pixels.

| Plane | Unit | Meaning |
| --- | --- | --- |
| Heat | 48 s | Time of peak exposure. Zero marks masonry. |
| Descent | 4 px | Downward displacement after the timber settles |
| Fracture | 48 s | Start of a 45-second fall. Zero keeps a cell stationary. |
| Bounce | Intensity | Diffuse reflected colour on the wall behind the fuel |

FC01 contains four ASCII magic bytes, the original 128-byte PT01 inventory, these planes in order, then a little-endian CRC32 of all previous bytes. The browser bounds decompression and verifies the parent and member checksums. These detect mixing or corruption. This profile requires a trusted Cobalt print, geometry and renderer. It does not accept a shader or code from a painting.

The same Blood source builds the headless and Wasm paths. The original LFB1 / LFD1 interpreter validates and indexes the plates. Its stationary inks fill one world surface. The lighting pass lays down reflected colour, then visits the falling material from the bottom up. This ordering preserves foreground fragments across plate boundaries. The flame pass selects poses and maps source rows into a contracting envelope for each fire, skipping duplicate destination rows. The last flame expires after 110 minutes. The browser then wakes for whole seconds only.

A second bed buffer prepares the following second in 24 slices. A jump to the neighbouring second finishes missing slices before switching. A distant seek discards partial work. Neither operation reads previous frame colours as a simulation input. The staged path costs an extra 33,177,600 bytes. These timings and maps are artistic choices. The footage supplies the flame motion. It provides no observation of how these logs would burn down over three hours.

## Editable edition measurements

The edited build occupies 12,219,211 bytes including a 30,020-byte Wasm player. It still uses the original nine tiles and the same 207,053-byte compressed fuel map. Linear memory is 208,666,624 bytes. No extra image variant is stored per edit.

The lighting pass evaluates bounce once per 4 × 4 fuel cell and shares the fall calculation across four adjacent pixels. Run `node studio/ember/evening/compare.mjs "$OUT" "$PRIOR_WASM"` with the earlier per-pixel build using the same control ABI. One local Node run alternated module order on 60 4K requests, comparing every returned byte. All 60 frames matched. For the 48 distant requests after the boundary cases, the median fell from 105.96 to 53.57 ms and p95 from 140.96 to 74.31 ms. A separate 24-seek run of the current build gave a median of 69.86 ms. The workstation was also encoding video. These are local CPU-side rendering observations, excluding browser display and physical power.

## Original edition evidence

One local build used 11,865,911 bytes for the nine existing tiles and directory plus 207,053 bytes for the gzip fuel map. The Wasm module was 24,978 bytes. The whole static directory including the poster, licences, page and runtime was **12,209,374 bytes**. The browser module reserved 208,666,624 bytes of linear memory. Process and display memory are additional.

Fresh native processes matched Wasm byte for byte at 18 selected samples including the minute boundary, late embers, end and reverse seeks. The checks exercise complete, interrupted and discarded staged work. Offline Chromium opened directly on the embers, sought backwards to flames and forwards to ash, and reproduced the native pixels at the tested points. A mismatched map, oversized decompression, swapped tile and invalid sample requests were rejected. These checks sample the timeline. They do not exhaust all 648,001 positions or establish three hours of continuous presentation.

The count of pixels with red above 80 in individual native frames provides a coarse check on the change of state. At 0, 45, 80, 110, 125, 155 and 180 minutes the counts were 1,232,835, 759,688, 380,357, 361,569, 175,905, 14,238 and 0. Flame and ember brightness can rise locally.

Single local Node/Wasm runs, milliseconds for drawing into the borrowed RGBA surface, excluding Canvas and display. Each sequential run covers 360 samples after a warm-up. The initial implementation spent roughly 69–77 ms on a full lighting refresh each second.

| Start sample | Median | p95 | Maximum |
| --- | ---: | ---: | ---: |
| 0 | 1.81 | 7.31 | 11.08 |
| 240,000 | 1.35 | 6.40 | 7.54 |
| 390,000 | 0.93 | 7.14 | 8.80 |
| 24 distant seeks | 74.53 | 77.01 | 77.18 |

Device power, actual refresh, long-session memory and independent artistic review remain open. Review late flame contours at native scale and compare the four-pixel incident grid with finer landing positions during a slow fall.

## Transfer a saved moment

[Preview a saved link](../../../sdk/bindings/) to see its edition and
settings. To switch an old fire to individual log lighting, enable it in
the preview before applying. Leave it off to retain the original light.
The offline exporter also accepts the resulting named link.

## Continuous offline playback

The wall-clock check runs in a local headless Chromium context with unmodified animation timing. It serves the compiled site from the output directory, takes the context offline after startup and checks a full canvas digest against a fresh native process at the observed sample once a minute. It also tracks foreground visibility, new requests, sample drift and Canvas submissions. Start with a new output directory or retain the previous log before redirecting.

```sh
node studio/ember/evening/soak.mjs "$D" "$OUT" > "$OUT/soak.ndjson"
node studio/ember/evening/audit.mjs "$OUT"
node --test studio/ember/evening/audit.test.mjs
```

During a run use `node studio/ember/evening/audit.mjs "$OUT" --partial` for progress. The full audit requires all 181 observations, the final Replay state and the completion record. It rechecks the identities of the loaded files. A process exit or a partial log supplies no completion evidence. The log contains JS heap samples, which omit browser and GPU allocations. The longest gap includes the one-second cadence of the coals and readback overhead. The check cannot measure physical display refresh or energy.
