# River hours, on demand

Open a local waterfall painting in a browser. The first frame uses a
[pose group](PAGES.md) and its index. Each current follows its own Blood
clock. The timeline can jump to another day while the viewer retrieves
only the groups needed at that time.

## Run locally

From the repository root set `pack` to an approved local .qfp.gz from
the [waterfall compiler](../../experiments/signals/FALLS.md). Use a
little-endian machine with Python 3 and a current browser. No Node or
native build is required to view it.

```sh
python3 -B blood-native/transport/viewer.py "$pack"
```

Open the printed **http://127.0.0.1** URL in the same machine's browser.
The default picks a free port. Use `--port 8757` for a predictable URL.
Stop the server with Ctrl+C. Each launch validates the pack and builds
the groups in memory before printing the URL. No files are written.
The default groups contain twelve poses. Use `--step 24` to trade more
opening bytes for fewer later requests.

The server binds only to IPv4 loopback, checks Host and origin headers
and serves an explicit list of reader files and this painting's groups.
There is no filesystem route, source video, directory listing or
external service. Any local process able to reach the port can access
the painting. Use a trusted machine and close the server when finished.
Keep restricted packs and screenshots local.

## Explore

* **Play** advances from the first paused frame. Space toggles playback
  when focus is on the page body. Playback pauses when the tab is hidden.
  Fullscreen expands the painting while keeping its source pixel grid.
* The main slider scrubs within the current minute. Step one frame,
  type an exact frame number, or jump by one hour, one day or 45 days.
  Start returns to frame zero without changing the mix.
* Move any current slider to hold that exact pose. Hold toggles its pin.
  Solo temporarily runs one current while the rest freeze. Select the
  same solo again to restore your pins. Dragging a slider leaves solo.
  Release all rejoins the timeline. Changes pause playback for inspection.
* Flow variation uses the [Blood driver](../life/flow.blood) at seed 71.
  Zero follows the unmodified schedule. Light can retain the original
  colours or run a short or long daylight cycle. Both operate at the
  selected sample without decoding intermediate motion.

The strip under the painting marks the loaded groups. The byte count
covers response bodies read for the painting, including failed attempts.
While playing, the reader looks ahead half a second and requests any
missing groups. A slow connection can hold a frame longer. The player
keeps the previous complete frame while waiting. A superseding seek
cancels the older request. Retry returns to the failed destination after
a transfer error. An interrupted preload is retried on demand. The
viewer keeps pages in memory for the session. Reloading starts fresh.

## Browser verification

Run against a 12 Hz multi-current braid named demo.qfp.gz with the
native player in PLAYER, Chromium in CHROME, Node and Playwright installed.

```sh
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
python3 -B blood-native/transport/check_viewer.py "$pack"
```

[Measured opening bodies](viewer-results.json) on the real local
waterfall editions in headless Chromium 159 include the requests through
the first visible frame. These sums use the sizes of files requested
from the actual loopback server, with no HTTP compression. They exclude
HTTP headers and give no physical presentation timing.

| Edition | Original gzip | Manifest and first group | Entire initial reader and painting |
| --- | ---: | ---: | ---: |
| Sunlight, five currents | 888,313 | 111,020 | 162,424 |
| Islands, four currents | 900,893 | 114,560 | 165,964 |
| Islands with individual edge repair | 908,858 | 115,525 | 166,929 |

The verifier reads every pixel back from the 320 × 180 canvas and
compares its digest with native Blood crops, supplied poses and light
output. It checks sequential frames across a page boundary, hold and
solo, a 45-day jump and recovery after corruption. A delayed seek must
leave the old frame intact and lose to a newer destination. The server
tests include foreign Host, Origin and cross-site headers plus paths
outside the asset list. Desktop and phone checks cover 1366 × 850 and
390 × 844 layouts. The optional `--screenshot` argument accepts a local
prefix for both layout captures. No source footage or captures are
included in the results.

### Limit the motion cache

Add `--cache-bytes 2220000` to the launch command to reproduce the
[bounded reader](PAGES.md#keep-motion-inside-a-decoded-group-budget)
on Bridge. The viewer shortens lookahead before dropping a requested
frame. If a single pose cannot fit, it keeps the previous picture and
reports the limit. The footer shows the displayed program size, cache
allowance, evictions and repeated response bytes. Predictive requests
can change the cache before the next presentation.

The local Chromium check at this setting exercised cancellation,
a damaged group and retry, held and solo currents, a 45-day jump and
playback. It matched native crops and finished with two evictions and
172,230 repeat bytes. Its initial viewer and painting bodies totalled
181,833 bytes, including 127,529 painting bytes.
