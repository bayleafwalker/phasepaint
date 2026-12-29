# A moving picture while the detail arrives

Build a separate static site from a finished local print. D contains the original nine LFB files, PT01 inventory and site directory. OUT is a separate directory for the new site. Keep the credits and the original source licence with the compiled work. The research builds stay local.

```sh
python3 sdk/tiles/progressive.py "$D" "$OUT" 8
python3 -m http.server 8080 --bind 127.0.0.1 --directory "$OUT"
```

Open http://127.0.0.1:8080/ in a browser. The opening version plays the whole minute. Scrub or pause while the detail downloads. One sample position controls every tile. Once the full print draws that position successfully on a separate canvas, the player switches the entire picture in one turn. A late traveller cannot arrive one tile ahead of the lamp. The playback clock keeps its previous origin.

The host offers **Load 4K** when the initial canvas already covers the display area in device pixels, when the browser signals data saving, or after an upgrade failure. Otherwise it starts the upgrade automatically. Retrying reopens the print and normal HTTP caching applies. If the moving base fails, the host tries the direct UHD path. If both fail it shows the poster. Reduced motion starts paused. After loading, the selected version can seek with the network disconnected. Reloading offline still requires the assets locally.

| Spatial divisor | Opening dimensions | Rain PB01 bytes | Fire PB01 bytes |
| --- | ---: | ---: | ---: |
| 4 | 960 × 540 | 2,439,658 | 2,384,567 |
| 8 (default) | 480 × 270 | 849,498 | 993,769 |
| 16 | 240 × 135 | 285,954 | 378,256 |

Spatial sampling takes the source pixel at (dx+d/2, dy+d/2) for each output (x,y) and divisor d. Ground, empty poses and overlaid strokes agree at those coordinates. All 3,600 sample positions remain. Small objects can disappear between sample centres. The smallest version fits a 500 kB motion budget for both paintings. Include the poster, HTML, CSS and executable files separately for a cold visit.

## Reading the bundle

All integers are little-endian unsigned 32-bit values. The host chooses the Wasm module and fetches it once. PB01 carries data only.

| Offset | Contents |
| ---: | --- |
| 0 | Four ASCII bytes PB01 |
| 4 | Spatial divisor 4, 8 or 16 |
| 8 | Ten byte lengths for ground and nine row-major plates |
| 48 | Exact 128-byte parent PT01, checked against edition.pt |
| 176 | A 128-byte PT01 directory of the sampled members, with dimensions supplied by the divisor |
| 304 | Optional RGB PNG followed by nine gzip LFD1 members |
| End − 4 | CRC32 of all preceding bytes |

The sampled directory uses the existing PT01 size and checksum fields. Its wire checksum for each tile covers the gzip bytes. The parent stays unchanged. The loader caps bytes before the trailing checksum at 8 MiB, checks exact coverage and charges the existing conservative UHD memory reservation for each open version. The 96 MiB sampled directory ceiling also charges a full UHD ground if present. During upgrade, the old version and opening reservation overlap. The original host pool can refuse an upgrade and leave the base running. The reservation models buffers, not measured browser RSS. CRCs detect accidental mixing. Only compile trusted local print directories, including their HTML.

## Reproduce the checks

Use Node 24, Chromium in CHROME, the Python authoring environment and the local native library.

```sh
sh sdk/native/check.sh
sh sdk/tiles/build.sh
python3 sdk/tiles/reading_test.py
node --test sdk/tiles/*.test.mjs
node sdk/tiles/check-progressive.mjs "$D" "$OUT"
node sdk/tiles/bench-progressive.mjs "$OUT"
```

The interruption check compares every pixel of selected base frames with the native pixel centres. It fails a different UHD member on each attempt, seeks after each failure, holds the final tile during a seek to sample 3599 and checks that sample immediately after promotion. It then disconnects, checks UHD samples 0 and 617, and corrupts the base on a fresh visit to check fallback. Both works passed at all three scales, covering 57 failures across the two paintings and three scales. The standard direct player also passed its five native frame comparisons on each work.

### Cold local HTTP

Single runs in desktop Chromium with 5 Mbit/s download, 80 ms latency, no caching or HTTP compression. The width is in CSS pixels at device scale one. Motion is the first animation frame callback observing an advanced sample. The 4K timestamp is the first observation of the full edition. CDP body counts include partial responses, exclude HTTP headers and are rounded to decimal MB.

| Painting | Width | Path | First advance | 4K ready | At 5 s | Complete |
| --- | ---: | --- | ---: | ---: | ---: | ---: |
| Rain | 390 | Base only | 2.31 s | — | 1.16 MB | 1.16 MB |
| Rain | 1200 | Progressive | 2.31 s | 30.44 s | 2.82 MB | 17.63 MB |
| Rain | 1200 | Direct | 29.12 s | 29.08 s | 2.97 MB | 16.78 MB |
| Fire | 390 | Base only | 2.52 s | — | 1.14 MB | 1.14 MB |
| Fire | 1200 | Progressive | 2.52 s | 22.91 s | 2.49 MB | 13.01 MB |
| Fire | 1200 | Direct | 21.11 s | 21.04 s | 2.51 MB | 12.01 MB |

The wider view spends about the same bytes in the first five seconds either way. Progressive playback buys earlier motion at the cost of the extra base and a later UHD frame. Each version covers the full minute. Repeat with the [device procedure](DEVICE.md) adapted to this host before drawing conclusions about physical presentation, energy, high-density phones or other networks.
