# Two histories at one instant

The ferry passes at 02:00. By 03:20 its wake is gone. At that instant the
two harbour pictures are byte-identical. At 11:30 the windows are dark in
one history and lit in the other. The difference comes from the earlier
decision and its timetable. A saved frame alone cannot pick the right
future.

This directory contains a static browser experiment using two existing
[Listening Room paintings](https://github.com/bayleafwalker/listening-room/tree/638879e87cd2c13252ab6f7f03193d554a687abb/src/pixel_scenes).
The reader evaluates individual materials, a local animation clock and
a branch-specific history on demand. The small demonstration host adds
a playback clock, seeking, a draggable comparison and a pixel difference
view. It starts paused and stays silent. The data format is specific to
these two paintings. It has no dependency on the Phasepaint Wasm runtime.

## Build and see it

Use the local [Listening Room source revision](https://github.com/bayleafwalker/listening-room/tree/638879e87cd2c13252ab6f7f03193d554a687abb)
at `638879e87cd2c13252ab6f7f03193d554a687abb`. The two projects stay
separate. Run the following in this directory, setting `LR` to the root
containing Listening Room's `src/`. Only the Python compiler files and
six visual source files listed in [build.py](build.py) are needed.

```sh
export LR=/absolute/path/to/listening-room
python3.12 -m venv /tmp/harbour-env
. /tmp/harbour-env/bin/activate
python -m pip install numpy==2.3.5 Pillow==13.0.0
python build.py --source "$LR"
node --test harbour.test.mjs
python -m http.server 8071 --bind 127.0.0.1
```

Open [the viewer](http://127.0.0.1:8071/). Try **Wake**, **Still water**
and **Windows**. Mark changes highlights every differing pixel in gold.
Switch to **Kipinäkoski** to see how adding a log changes the fire and
kettle while leaving the waterfall alone. The comparison divider and time
slider both accept arrow keys. The slider moves a second per key press or
one millisecond with Shift. Starting playback hides the comparison overlay.
The player pauses when the tab becomes hidden.
While the comparison is playing outside the viewport, its clock continues
and its frame callbacks stop. Returning to the painting draws at the current
phase. Selecting either side all the way across draws one history per frame.

For a one-painting build add `--only talvisatama` or `--only kipinakoski`.
Generated files under `packs/` are ignored. The demo initially selects
Talvisatama. A host that needs only the waterfall can call the module
directly.

## Embed a painting

```html
<canvas id="view" aria-label="Snow falling over a winter harbour"></canvas>
<script type="module">
  import {openHarbour} from './harbour.mjs'
  const room = await openHarbour('talvisatama')
  const view = document.getElementById('view')
  view.width = room.width
  view.height = room.height
  const ctx = view.getContext('2d', {alpha:false})
  function show(ms, branch) {
    ctx.putImageData(new ImageData(room.draw(ms, branch), room.width, room.height), 0, 0)
  }
  show(138000, 'crossing')
</script>
```

`openHarbour(name = 'talvisatama')` returns the fields below.

| Field | Contract |
| --- | --- |
| width, height | 1,720 × 720 logical pixels |
| durationMs | 960,000 ms shared by both histories |
| branches | Harbour uses `crossing`, `cancelled`. Falls uses `tended`, `unattended`. Each defaults to the first. |
| draw(ms, branch) | A borrowed Uint8ClampedArray containing opaque row-major RGBA8. Copy with `.slice()` before retaining it across draws. The host supplies elapsed milliseconds. Fractional values floor to integer milliseconds. Finite values within the safe integer range wrap both ways. |
| drawPair(ms, first, second) | Draws both histories in branch order into two caller-owned Uint8ClampedArray frame buffers. The buffers must be distinct and each have `width * height * 4` bytes. The local materials are painted once and both histories then apply their own world effects. |
| dirtyRects | A frozen rectangle list when opening a compatible painting with `{damage:true}`. The first target write must be full-frame, then these conservative rectangles may be submitted. Otherwise null. See the [rendering experiment](PERFORMANCE.md). |

One host time drives both histories. Sample the same time with the other
branch to compare. When time advances, the 576-step local loop runs at
24 Hz. The separate 16-minute timetable evaluates exact millisecond ages,
including the interval between a crossing and the arrival of its wake.
The host can hold a sample, replay it, or jump straight to any other time.
There is no catch-up simulation.

## Static hosting

Copy `harbour.mjs`, `NOTICE.txt` and the selected files in
`packs/*.harbour.gz` next to one another, preserving the directory layout.
For the comparator also copy `index.html`, `viewer.css` and `viewer.mjs`.
Serve the JS files as JavaScript and the packets as opaque bytes. The
reader also accepts an HTTP gzip layer already decoded by Fetch. Use
HTTPS or localhost. This module needs Fetch, DecompressionStream, Web
Crypto and little-endian typed arrays. A canvas is needed by the example
host. Keep a static poster in hosts that support older browsers.

| Painting | Packet | Reader plus packet | Decoded packet |
| --- | ---: | ---: | ---: |
| Talvisatama | 983,864 B | 1,003,365 B | 6,967,188 B |
| Kipinäkoski | 1,071,161 B | 1,090,662 B | 5,050,672 B |

These are local file sizes. The 19,501-byte JS reader is counted once per
cold load, before optional HTTP compression. The comparator initially
requests five files for the harbour including HTML, CSS and both modules.
The first view totals 1,018,277 B, or 996,269 B with gzip-9 on the four text
files and the original packet. No other painting is fetched until requested.
Header bytes, a surrounding site and the licence notice are excluded.
Swapping to the falls fetches one additional packet.
Swapping back reused the browser cache under an immutable response policy.
The decoded column describes the packet alone. The reader also holds
the plate, its working output, masks and lookup tables. Each full RGBA
buffer takes 4,953,600 B. The comparison host adds two history buffers,
a difference buffer and canvas storage.

A separate Node 24 probe retained 20,802,996 B in array buffers above
a warmed process baseline for the harbour and 16,931,848 B for the falls.
The retained count was the same after 64 draws. This measurement excludes
the JavaScript heap, canvases, display textures and peak allocation during
opening. Reusing the packet space for decoded wave tables and dropping
unused masks reduced the initial implementation's counts by 20.8% and
16.0% respectively. The probe uses one fresh process per painting.

```sh
node --expose-gc memory.mjs talvisatama
node --expose-gc memory.mjs kipinakoski
```

Once a painting is open, playback, seeks and branch changes require no
network. If opening the other painting fails, the current one remains
available. Offline reload and first access to uncached paintings require
a separate cache policy. The host can keep an independent audio element
running through visual changes.

Publish each module and its matching packets under one versioned path.
The runtime compares decoded content to an allowlist before reading
the scene. Keep the prior directory and switch the host URL back if a
release fails. The builder checks source hashes and each output before
atomically replacing that packet. An incompatible Pillow 11.1.0 build
changed seven mask bytes in Kipinäkoski's waterline region. It failed
the digest check and left the prior packet intact.

## What the compiler keeps

The indexed source plate, palette, masks, category of each local material,
authored paths, compiled particle coordinates and a finite set of shade
tables live in a bounded data packet. The world layer keeps the public
timetable and effect parameters. The wave stores arrival delays, ink and
a profile that decays over 14 seconds. The browser rebuilds the active
front from these data. It evaluates each layer in order and applies snow
last. No complete movie frames are stored.

The build runs the pinned external renderer in a separate Python process
against verified files. The [adapter](bridge.py) reads numeric tables from
the compiler's private closure layout. A detached grayscale probe samples
its ripple response. This is intentionally version-sensitive. A new
Listening Room implementation requires a reviewed adapter, fresh parity
tests and new digests. Both the local and browser side accept only these
two built-in editions. This experiment provides visual evidence for a
host interface. It does not define a general publishing format or a
native Phasepaint decoder.

## Reproduce the checks

After building both paintings, use Node 24 and Python Playwright with
a local Chromium executable. Set `TEST_CHROME` to its actual path.

```sh
node --test harbour.test.mjs
python -m pip install playwright
export TEST_CHROME="$(command -v chromium)"
python viewer_test.py
python http_test.py
python check.py --source "$LR" --full --output /tmp/harbour-check.json
```

The pack-dependent Node tests explicitly skip missing editions. A full
run includes eight passing tests. The browser harness routes every request
to local fixtures, opens the selected painting and disconnects before
sampling. It compares SHA-256 hashes of complete canvas readbacks to
fresh calls to Listening Room's `Scene.rgba_at`. Each painting gets 660
timestamps on both branches. They include every local tick during a
moving effect, the edges of events, random seeks, very large positive
and negative wraps, and repeated samples. Drop `--full` for the short
boundary suite. These samples cover both loops without enumerating
every millisecond of the 16-minute histories.

| Visual check | Time | Different pixels out of 1,238,400 |
| --- | --- | ---: |
| Crossing wake | 02:18 | 81,910 |
| Later ripples | 02:36 | 132,296 |
| After the wake | 03:20 | 0 |
| Waiting room and reflections | 11:30 | 14,752 |
| Fire and kettle | 11:30 | 78,241 |

In the cancelled history the full harbour images at 02:18 and 11:30
match exactly. The two samples are separated by 23 complete local loops.
See the [measured comparison](measurements.json) and [licensing and
source record](NOTICE.txt).

## Playback costs on the first release

The first release run in headless Chromium 158.0.8127.0 matched all 2,640
reference images after the network was disconnected. Median and 95th
percentile timings below are in milliseconds on a shared machine.

| Painting | Python reference draw | Browser draw | Warm browser draw and canvas write |
| --- | ---: | ---: | ---: |
| Talvisatama | 9.43 / 40.37 | 5.95 / 36.3 | 7.95 / 28.4 |
| Kipinäkoski | 15.05 / 88.35 | 5.70 / 39.5 | 6.90 / 67.3 |

The first two columns use the 1,320 samples per painting. The last uses
160 consecutive draws of one active history after 20 warm-up draws.
Canvas writes use `putImageData`. The timing excludes display, hashing
and reading pixels back. The demonstration draws two histories and
computes its difference map only while paused.

At 24 Hz, a presentation interval lasts 41.67 ms. The waterfall's 95th
percentile exceeded it in this run. Other runs on the same host varied
substantially. The host samples current time and skips missed frames.
These measurements establish transfer sizes and correctness at sampled
times. Real display smoothness, power draw, Safari and phones remain
untested.

The [next rendering experiment](PERFORMANCE.md) compares the paired draw,
point effects, patch rows, sparse writes and playback scheduling with their
controls. It also checks the paired canvases against the pinned source.
