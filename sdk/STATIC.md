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

The switch uses the camera, sample and holds at activation. The host
pauses briefly while validating and drawing into a replacement canvas.
Playing scenes resume from the transferred sample. **Save painting**,
**Save view** and **Save offline HTML** follow the active edition. An
offline export contains that single edition and has no upgrade dependency.
Planning for memory must include both editions during the switch, plus
temporary reconstruction buffers. Patch reconstruction runs on the page
thread. Transfer size alone cannot predict interruptions to animation.

Run `FIREFOX=firefox node sdk/check-static-upgrade.mjs` with the native
reader built. Set `PP_ARM_READER` for additional QEMU checks. The local
North Mole fixture opened with a 2,073-byte base and a 51,915-byte reader.
The test fetched the patch and decoder only after the viewer requested detail.

| Upgrade comparison | Bytes |
| --- | ---: |
| Full file | 6,346 |
| Full file under gzip level 9 | 2,229 |
| LFR1 patch | 523 |
| Cold patch decoder | 1,219 |
| Extra page metadata (8,175 vs 7,840) | 335 |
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

## Measured transfers

`FIREFOX=firefox node sdk/check-static.mjs` uses the native SDK reader,
Chromium and stock Firefox. The loopback server labels assets immutable
and HTML no-store. Each row is a page navigation in order within one
browser profile. Counts are successful response body bytes at the server,
excluding headers, TLS and unrelated browser traffic. No extra HTTP
compression was enabled. Each reader is fetched once per browser.

| Page | HTML | Reader transferred | Painting transferred | Total bytes |
| --- | ---: | ---: | ---: | ---: |
| LFB1 | 4,671 | 51,915 | 2,236 | 58,822 |
| LFD1 | 4,671 | 0 | 1,489 | 6,160 |
| QFP1 | 4,520 | 51,073 | 4,950 | 60,543 |
| QFP2 | 4,522 | 0 | 890,961 | 895,483 |
| LFB1 again, default camera | 4,459 | 0 | 0 | 4,459 |
| PI01 full panorama | 4,596 | 41,241 | 166,927 | 212,764 |
| PS01 selected region | 4,595 | 0 | 25,823 | 30,418 |

The six saved views matched native RGBA in Chromium and Firefox 162.0.2.
Chromium then disconnected, zoomed and stepped one sample on each page.
Each offline HTML export matched the corresponding CLI file byte for
byte and reopened with the same pixels in a fresh offline browser context.
The suite also exercises corrupted reader and painting bytes, short,
oversized and interrupted painting responses, retries and a mismatched
build-time request. Cache reuse here saves network transfers. Each new
document still instantiates its own decoder. These tests do not measure
mobile energy, WAN latency, or production hosting costs.
