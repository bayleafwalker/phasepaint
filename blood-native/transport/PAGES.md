# Start a painting before downloading all its motion

A visitor can see the exact opening second of River hours after
**111,020 bytes** of the sunlight edition. Loading all groups takes
889,774 bytes including the directory, 0.16% more than the ordinary
888,313-byte gzip. The viewer can jump ahead without loading the
intervening poses. Every visible frame still comes from Blood.

Use this route for large paintings with many poses. Prefer a single
pack for tiny scenes. Prefer [versioned delivery](DELIVERY.md) if the
reader already has a matching edition or a patch base. The normal
player and the video compiler keep their existing formats.

[Try the local River hours viewer](VIEWER.md) to pan through time, hold
individual currents and inspect transfer costs using an existing pack.

## Compile from a waterfall export

Set `pack` to an existing [waterfall compiler](../../experiments/signals/FALLS.md)
output such as a five-current, 12 Hz braid compiled with
`--transport small`. Both plain LFB1 and compact LFD1 work. From the
root, choose a fresh directory and run the following locally.

```sh
out=$(mktemp -d)
pin=$(python3 -B blood-native/transport/pages.py "$pack" "$out/motion" --step 12)
printf '%s\n' "$pin"
```

The result contains pages.json and numbered gzip members. Use the
printed SHA-256 pin from trusted configuration. Serve all resources on
the same secure origin as the viewer. Keep the gzip members binary
without HTTP Content-Encoding. The default step is the authored sample
rate capped at 384, increased if needed to fit the longest layer into
384 groups. An explicit step must still fit this group budget. Step counts **poses per group**, so it only maps to
seconds when a clock advances one pose per sample. No source footage
or inference runtime is needed to prepare groups from a verified pack.

## Use with the browser Blood reader

```js
import {openPages} from './blood-native/transport/pages.mjs'

const pages = await openPages(wasmBytes, '/motion/pages.json', pin)
let active = await pages.prepare({ticks: Array.from({length: 12}, (_, t) => t)})
show(active.draw(0), active.width, active.height)

// Start this while the first window plays. A failed request leaves
// active intact. Keep the last good frame until the replacement arrives.
async function seek(tick, signal) {
  const view = await pages.prepare({ticks: [tick], signal})
  signal?.throwIfAborted()
  const pixels = view.draw(tick)
  active = view
  show(pixels, view.width, view.height)
}
```

Use `active.covers(tick)` for a synchronous check before drawing. For
independently driven clocks pass a list of complete clock vectors as
`pages.prepare({phases: [ratios]})`. Then call `view.drawPhases(ratios)`
with one integer numerator/denominator pair per clock, following the
[existing reader](../../experiments/living/lifeblood/program.mjs).
The reader uses exact BigInt products to choose groups, including
signed turns. Render calls reuse the program's RGBA scratch array.

A new preparation cancels an earlier in-flight one. Successful
preparations retain loaded groups in memory. An older view keeps its
original coverage and stays usable while the next one assembles.
Unloaded poses raise an error instead of silently omitting paint.
After an error retry the request or load the full pinned edition.
The program never reports an incomplete body as a complete pack.

To finish in the background when bandwidth permits, wait until the
current interaction settles, then call `await pages.prepare({complete:true})`.
On that returned view `copyTransport()` supplies the exact inflated
transport bytes. `await view.cacheComplete()` places those bytes in
the versioned reader's browser cache. Its next opening verifies the
edition manifest and needs no pack transfer. Browser storage may fail
or be evicted. Partial groups stay in memory only. Releasing old views
allows their Wasm instances to be collected.

## Measured transfer

[Recorded Chromium 159 results](pages.json) use a local intercepted
origin. All columns are body bytes. The opening includes the manifest
and the groups needed for samples 0 through 11. Next measures the extra
bytes to draw sample 12. All groups includes the manifest once. Program
is the size of the first assembled input to Blood, excluding Wasm,
download caches, the RGBA surfaces and temporary allocations.

| Painting | Full gzip | Opening | Next | All groups | First program |
| --- | ---: | ---: | ---: | ---: | ---: |
| Sunlight | 888,313 | 111,020 | 70,755 | 889,774 | 640,020 |
| Islands | 900,893 | 114,560 | 72,869 | 905,863 | 649,480 |
| Editable | 888,263 | 111,012 | 70,746 | 889,652 | 639,956 |
| Last Ferry LFB1 | 20,673 | 10,981 | 0 | 29,962 | 23,720 |
| Last Ferry LFD1 | 4,642 | 4,117 | 0 | 7,140 | 23,720 |
| North Mole | 1,391 | 1,397 | 194 | 1,882 | 4,436 |
| Reed Light | 4,231 | 4,955 | 137 | 10,596 | 3,584 |

The three waterfall passes used 12 poses per group. Four-pose groups
on the small controls exercised empty poses and offset clocks. At
10 Mbps, sunlight's opening saves about 622 ms of serialization.
Additional round trips, HTTP headers, indexing, compilation and drawing
are outside these numbers. The viewer needs a manifest request before
the first group. A seek may require several groups when the currents
are out of phase. Each expanded window rebuilds a program, so prefetch
ahead of playback and switch after success. No guarantee of continuous
playback follows from the byte counts.

## Contract and checks

The compiler validates the entire input before splitting the poses.
The LifePages1 manifest binds every compressed member's length and
digest, its expanded length and the final inflated program digest.
Group zero starts with the complete header, events, and layer tables.
Each table retains its first absolute word offset and records subsequent
pose lengths in words. Storing lengths cut sunlight's opening from
119,373 to 111,020 bytes. Group g contains pose bodies whose ordinal
divided by the step rounds down to g, in original layer and pose order.
Static layers therefore accompany the first group. A group can be empty.

The reader checks the layout against the declared per-group lengths
before opening the program. It rebuilds absolute offsets for resident
bodies, with zero-length placeholders elsewhere. Blood validates this
input. A wrapper checks every selected layer before exposing a draw.
A genuinely empty pose needs no extra group. Complete reconstruction
also verifies the byte-level digest before any cache promotion. The
limits are a 64 KiB manifest, 32 MiB expanded program, 384 groups,
4,096 requested samples or vectors per preparation and four concurrent
downloads per batch. A reader retaining the whole painting will use
more memory than direct playback.

Run the controls from the repository root with Python, Node, Playwright,
CHROME and PLAYER set as in [delivery tests](DELIVERY.md).

```sh
python3 -B blood-native/transport/test_pages.py
python3 -B blood-native/transport/check_pages.py
python3 -B blood-native/transport/check_pages.py --river "$sunlight" "$islands" "$editable"
```

The last three inputs are locally held demo.qfp.gz files from the
waterfall delivery set in that order. The suite compares complete
browser RGBA frames with native Blood across the opening, backward
jumps, wrap, the maximum safe integer sample and independently supplied
signed clock positions. It checks full reconstruction and reopens the
result through the normal edition cache. A wrong pin, impossible group
size, malformed pose offset, wrong final digest and deliberately
corrupted group must all fail. The previous window remains usable and a
retry succeeds. Other controls cover superseded requests, cancellation,
empty groups, incomplete export, out-of-range time and missing poses.

## Keep motion inside a decoded group budget

Pass `{cacheBytes:2220000}` as the fourth argument to `openPages`.
The default is the 32 MiB program limit. Group zero includes the index
and stays resident. `reader.requiredBytes({ticks})` and
`reader.requiredBytes({phases})` price a window before fetching it.
A window that cannot fit fails before requesting its missing groups.
The same applies to a complete download. Use a separate full reader
for explicit cache promotion when the budget is smaller than the pack.

When a new group arrives, the reader evicts the least recently prepared
groups outside the requested window until the whole window fits.
A cache hit refreshes its position on prepare. Drawing a retained view
does not change that order. Failed or superseded preparations leave the
committed map and old frames intact. Release old views after presenting.
The cap covers decoded chunks in the committed map only. Assembly,
the old and pending views, decompression buffers, Wasm and display
surfaces all use additional memory.

Use `residentBytes`, `evictions`, `requestCount`, `bytes` and
`refetchBytes` for the whole session. Bytes count response bodies
observed by the reader as requests settle, including failed transfers.
A repeated request includes retries after a cancellation. The diagnostic
`receipts` list retains the latest 512 starts. The [cache test](cache-check.mjs)
checks both the byte totals and history limit over 520 further seeks.
