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

## Evidence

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

Device power, actual refresh, long-session memory and independent artistic review remain open. The next authoring work is to expose the fracture and reflected-light fields as editable relationships across subjects, and to review the last flame contours where the compressed envelope is shallow.

## Continuous offline playback

The wall-clock check runs in a local headless Chromium context with unmodified animation timing. It serves the compiled site from the output directory, takes the context offline after startup and checks a full canvas digest against a fresh native process at the observed sample once a minute. It also tracks foreground visibility, new requests, sample drift and Canvas submissions. Start with a new output directory or retain the previous log before redirecting.

```sh
node studio/ember/evening/soak.mjs "$D" "$OUT" > "$OUT/soak.ndjson"
node studio/ember/evening/audit.mjs "$OUT"
node --test studio/ember/evening/audit.test.mjs
```

During a run use `node studio/ember/evening/audit.mjs "$OUT" --partial` for progress. The full audit requires all 181 observations, the final Replay state and the completion record. It rechecks the identities of the loaded files. A process exit or a partial log supplies no completion evidence. The log contains JS heap samples, which omit browser and GPU allocations. The longest gap includes the one-second cadence of the coals and readback overhead. The check cannot measure physical display refresh or energy.
