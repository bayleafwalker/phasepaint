# Share a reader across static pages

Use this route for several paintings on one origin. Each page names an
immutable reader and the original binary painting. A visitor can take the
current camera and clock holds home in a self-contained HTML file.

From the repository root with Node 24, build a new directory.

```sh
cat > /tmp/paint-list.json <<JSON
[
  {"key":"index","src":"$PWD/experiments/living/lifeblood/programs/north-mole.qfp.gz"},
  {"key":"light","src":"$PWD/experiments/longform/demo.qfp.gz"}
]
JSON
node sdk/static.mjs /tmp/paint-list.json /tmp/paint-gallery
python3 -m http.server 8080 --bind 127.0.0.1 --directory /tmp/paint-gallery
```

Open [the first painting](http://127.0.0.1:8080/) or
[the lighthouse](http://127.0.0.1:8080/light.html). A site can embed a page
with `<iframe src="/paint/light.html" title="The Passing Light" loading="lazy"></iframe>`.
The reader starts paused. Use **Save offline HTML** after loading, then
open the saved file directly. Reopening the URL after a network outage
still depends on the host's caching policy.

The list accepts 1–128 entries. Each unique key uses up to 63 lowercase
ASCII letters, digits and internal or trailing hyphens. Resolve `src` and
optional `view` paths relative to the list. A view is an exact PR01 for
that painting. PI01 and PS01 views refer to the reconstructed region.
Keep private inputs out of the web root. The CLI writes files locally and
prints asset names, digests and sizes. It rejects an existing output
directory. The equivalent Node entry is `buildStatic(listPath, outPath)`.

## Serving the directory

- Serve HTML from a trusted HTTPS origin or localhost. Refresh or revalidate
  these small entry pages on updates. They carry the opening request and
  expected SHA-256 digests. Anyone able to change the page can change the
  trusted reader too.
- Serve hashed `.ppreader` and `.pp` files as byte-exact binary assets.
  Set `Cache-Control: public, max-age=31536000, immutable` on these two
  extensions for public content. An ordinary local Python server is enough
  for playback but may revalidate assets. Keep older hashed files available
  while prior pages may still reference them.
- The gzip layer inside a reader or painting belongs to the format. Avoid
  setting HTTP Content-Encoding for that existing layer. Any additional
  HTTP coding must decode back to the file as written.
- The page loads the two assets concurrently with same-origin requests,
  omits credentials, rejects redirects and bounds each decoded response by
  its declared length. It verifies both digests before mounting any reader.
  Retry bypasses a bad cache entry. The runtime needs gzip streams and
  import maps. The two Blood profiles also use WebAssembly.
- Whole files are required. The browser retains the painting for local
  replay, raw recovery and export. The export encodes 192 KiB slices
  and includes the runtime and a freshly saved view. Its final Blob still
  costs memory. Each edition must fit in memory. This route does not use HTTP ranges.

## Progressive layered editions

A page can open a complete moving painting and offer **Load detail**.
Use compatible LFB1 or LFD1 editions. The author decides whether each
clock means the same thing in both. The compiler checks dimensions,
cadence, title and ordered clock names. An optional opening PR01 must
belong to the base. Existing saved requests remain bound to their own
edition after a switch.

```json
[
  {
    "key": "index",
    "src": "editions/base.pp",
    "detail": "editions/detail.pp",
    "patch": "editions/detail.lfr"
  }
]
```

For direct upgrades supply just `src` and `detail` alongside the key.
For an LFR1 upgrade generate the three files with
`node sdk/progressive.mjs preview.pp full.pp editions`. See the
[compiler instructions](README.md#progressive-layered-playback).
If the compiler omits the patch, omit the field. Use the generated pair
when saving a starting view. The build replays any supplied patch and
requires the exact bytes of the declared detail file. Serve hashed
`.lfr` and `.pprevision` assets under the same immutable binary policy.
The latter is the pinned SDK patch decoder.

Playback and export remain available during download. The reader retries
with the full file when patch reconstruction or verification fails.
Cancellation or a failed full transfer keeps the opening edition active.
A candidate arriving while the renderer is released waits for an explicit
**Apply detail** after restoration. **Keep current draw and wake limits**
checks the candidate against the opening edition's declared work bounds.
A declined candidate can be retried locally after changing that setting.

The opening clock continues while the candidate is read and opened.
The switch freezes the camera, sample and holds for the final transfer
check and replacement draw. Synchronous validation can still delay a frame.
Playing scenes resume from the transferred sample. **Save painting**,
**Save view** and **Save offline HTML** follow the active edition. An
offline export contains that single edition and has no upgrade dependency.
Planning for memory must include both editions during the switch, plus
temporary reconstruction buffers. See [large upgrades](#large-upgrades)
for the worker policy and decoder budgets.

Run `FIREFOX=firefox node sdk/check-static-upgrade.mjs` with the native
reader built. Set `PP_ARM_READER` for additional QEMU checks. The local
North Mole fixture opened with a 2,073-byte base and a 51,487-byte reader.
The test fetched the patch and decoder only after the viewer requested detail.

| Upgrade comparison | Bytes |
| --- | ---: |
| Full file | 6,346 |
| Full file under gzip level 9 | 2,229 |
| LFR1 patch | 523 |
| Cold patch decoder | 1,219 |
| Extra page metadata (8,937 vs 8,602) | 335 |
| Cold patch and extra metadata | 2,077 |

The builder compares patch, cold decoder and extra metadata against the
smaller of the raw and gzip-compressed full file. In this example the
difference is 152 bytes before headers. Metadata travels with the page
even if nobody asks for detail. The opening plus upgrade exceeds the
gzipped full edition alone. Test time to motion and request cost on the
target host before choosing this arrangement.

Chromium and Firefox 162.0.2 reconstructed detail without requesting the
full edition. Chromium exercised a dropped response, cancellation, a
corrupt patch with successful and failed fallback, a delayed camera
change, a released renderer and a budget refusal followed by local retry.
Reopened offline exports matched native Linux and emulated ARM64 pixels
for the tested views. The build also rejected a malformed patch and
chose direct delivery for a valid but larger patch.

### Large upgrades

Three optional fields in a list entry control a layered upgrade.

| Field | Effect |
| --- | --- |
| `worker` | With a patch, set true to request a temporary module worker or false to stay on the page thread. The default requests a worker for expanded programs of at least 1 MiB. |
| `maxUpgradePixels` | Maximum output area for either edition, from 1 through 4,953,600 (default). The initial overview can fit down. Explicit saved requests must fit exactly. |
| `maxUpgradeLinearBytes` | Reject the build if the sum of both decoder ceilings exceeds this many bytes. Read `upgrade.linear` in the CLI report for the individual ceilings. |

The worker threshold is a heuristic from two sizes. The builder includes
worker source and policy bytes in the patch cost comparison. Direct
delivery wins if the patch no longer saves bytes. Only worker pages
enable Blob workers. They send the opening Blob, verified SDK decoder
and patch to a temporary worker and transfer back the reconstructed
buffer. The page checks the full digest, opens the Blood program and
draws the switch. If construction is blocked the page applies the patch.
A running worker failure falls back to the full file. Cancellation stops
the worker without activating its result.

Each progressive page pins explicit maxima on both Wasm memories,
including when the optional combined budget is omitted. The builder
derives them from the two programs and the chosen output area. Tests
reject a combined budget one byte short, accept the exact sum and force
growth past each limit in Chromium. A delayed Blob read verifies that
the base sample advances during the wait. The sum covers the active
pair of decoder arenas. It excludes source files, temporary byte arrays,
canvas buffers, browser overhead and allocations awaiting garbage
collection. An exported offline copy uses the standalone reader's limits.

To reproduce the earlier measurements at 7dbdde7, run `FIREFOX=firefox PP_REPEATS=9 node sdk/bench-static-upgrade.mjs`
on Linux with the native reader built. The synthetic 640 × 360 scene
requests 60 poses per second. Its opening file is 1,755,630 bytes,
the expanded detail package 4,430,003 bytes and the patch 878,289 bytes.
The benchmark rotates three configurations over fresh headless Chromium
processes using cold loopback requests. Each cell reports the median of
nine runs. The last row uses a 230,400-pixel output ceiling. All three
present the same grid. Each run compares the final saved view with a
fresh native render.

| Reconstruction | Click to switch ms | Longest callback gap ms | Longest canvas write gap ms | Renderer peak KiB | Combined Wasm limit B |
| --- | ---: | ---: | ---: | ---: | ---: |
| Page | 82.7 | 28.2 | 28.2 | 236,256 | 51,904,512 |
| Worker | 84.0 | 22.7 | 22.8 | 218,592 | 51,904,512 |
| Worker with smaller ceiling | 84.8 | 23.5 | 23.5 | 219,640 | 13,500,416 |

The switch timing ends at the first animation callback after activation.
Canvas intervals measure calls to `putImageData`. The process peak comes
from Linux VmHWM on the renderer identified by a Chromium trace. These
measurements cannot establish physical presentation cadence or mobile
energy. The smaller ceiling reduced permitted growth substantially.
The process peak stayed close to the ordinary worker run because the
decoder grows its retained history on demand. All three median gaps
exceeded one 60 Hz frame. In an earlier five-run series before moving
the freeze point, the worker's median write gap reached 29.3 ms against
27.3 ms on the page. Timing varies across runs.

Outside timing, the suite injects blocked construction, worker failure
and cancellation. Firefox 162.0.2 also applied the large patch in a
worker and matched native pixels without downloading the full edition.

### Opening a reconstructed edition

The reader now passes the verified patch output directly to the media
loader. It retains those bytes for retries, downloads and chunked offline
export. The loader still takes a private snapshot and validates PP01
sections. Direct downloads and fallback editions still use a Blob.
The large fixture checks disconnected export against the complete CLI
HTML on both paths, including the final partial chunk.

Run `PP_STAGES=1 PP_REPEATS=5 node sdk/bench-static-upgrade.mjs` to
instrument the reader in a fresh Chromium context. The harness inserts
marks after reader verification and checks their order. These are elapsed
intervals including scheduling and any intervening work. The initial
patch reconstruction and full SHA-256 check precede this breakdown.

| Worker median ms, five runs per version | Before | Direct bytes |
| --- | ---: | ---: |
| Open to snapshot start | 7.9 | 0.0 |
| Snapshot | 1.4 | 1.1 |
| Package checks and preparation to Wasm instantiation | 7.4 | 7.2 |
| Instantiate and prepare destination | 1.0 | 0.6 |
| Copy program | 1.4 | 1.4 |
| Blood index | 1.7 | 1.7 |
| Summary to core inspection | 3.0 | 2.7 |
| First draw | 2.5 | 2.4 |
| Canvas replacement and controls | 0.9 | 0.8 |

A separate five-run series without marks measured median click to
switch at 73.7 ms on the page, 74.4 ms with the worker and 74.9 ms
with the bounded worker. Median longest canvas write gaps were 31.1,
21.1 and 21.6 ms. Worker renderer peak reached 218,956 KiB (median).
Removing one full package read did not establish a lower process peak
or a guaranteed 60 Hz handoff. These numbers describe the direct handoff at 699ed10.

### Cooperative package validation

The static upgrade and the web component's patch path now give the
browser a scheduling opportunity after each full MiB with more bytes
left in that PP01 section. The core accepts an optional
`yieldValidation()` callback in the opening options. Its default
keeps verification independent of browser scheduling. The callback
receives no data. Throwing or rejecting stops validation. The private
snapshot stays fixed and both section checks must pass before decoding.
For large layered upgrades the same host callback now runs between
gzip chunks after approximately each MiB of decoded output, after the
program copy, after Blood indexing and after the admission summary.
The latter three checkpoints apply from 1 MiB of program data.
Individual Blood calls run to completion. Renderer restoration keeps
its own cancellation protocol. See [concurrent detail upgrades](README.md#concurrent-detail-upgrades)
for the shared web component queue.

At 3dd90dd the earlier worker interval split into 6.9 ms for the directory and
section checks, 0.1 ms for identity and 0.2 ms for preparation (medians
of three instrumented runs). With scheduling, section checks took
7.5 ms including waits across four checkpoints (median of five).
A separate five-run series without instrumentation gave a 75.0 ms
worker switch and 20.5 ms median longest canvas write gap. Timing
variation is large enough that these runs establish no speed advantage.
The benefit is an opportunity to play or cancel during a large check.

`sdk/bench-static-upgrade.mjs` holds the first checkpoint until the
base sample changes and compares the transferred view with native Blood.
`node sdk/check-progressive.mjs` removes an embedded painting at the
first checkpoint and checks that no further checkpoint, Wasm startup
or fallback download follows. Run the separate component timing with
`PP_STRESS=1 PP_WORKER=1 PP_STAGES=1 PP_DELAY=0 PP_MBPS=1000 PP_REPEATS=3 node sdk/bench-progressive.mjs`.
The worker's median submit gap was 20.2 ms cold and 26.6 ms warm on
loopback. Warm visits transferred zero response body bytes.

## Measured transfers

`FIREFOX=firefox node sdk/check-static.mjs` uses the native SDK reader,
Chromium and stock Firefox. The loopback server labels assets immutable
and HTML no-store. Each row is a page navigation in order within one
browser profile. Counts are successful response body bytes at the server,
excluding headers, TLS and unrelated browser traffic. No extra HTTP
compression was enabled. Each reader is fetched once per browser.

| Page | HTML | Reader transferred | Painting transferred | Total bytes |
| --- | ---: | ---: | ---: | ---: |
| LFB1 | 5,105 | 51,487 | 2,236 | 58,828 |
| LFD1 | 5,105 | 0 | 1,489 | 6,594 |
| QFP1 | 4,954 | 50,543 | 4,950 | 60,447 |
| QFP2 | 4,956 | 0 | 890,961 | 895,917 |
| LFB1 again, default camera | 4,893 | 0 | 0 | 4,893 |
| PI01 full panorama | 5,030 | 40,665 | 166,927 | 212,622 |
| PS01 selected region | 5,029 | 0 | 25,823 | 30,852 |

The six saved views matched native RGBA in Chromium and Firefox 162.0.2.
Chromium then disconnected, zoomed and stepped one sample on each page.
Each offline HTML export matched the corresponding CLI file byte for
byte and reopened with the same pixels in a fresh offline browser context.
The suite also exercises corrupted reader and painting bytes, short,
oversized and interrupted painting responses, retries and a mismatched
build-time request. Cache reuse here saves network transfers. Each new
document still instantiates its own decoder. These tests do not measure
mobile energy, WAN latency, or production hosting costs.
