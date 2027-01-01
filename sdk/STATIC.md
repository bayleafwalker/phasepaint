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
  costs memory. Large editions, progressive downloads and range streaming
  require separate planning.

## Measured transfers

`FIREFOX=firefox node sdk/check-static.mjs` uses the native SDK reader,
Chromium and stock Firefox. The loopback server labels assets immutable
and HTML no-store. Each row is a page navigation in order within one
browser profile. Counts are successful response body bytes at the server,
excluding headers, TLS and unrelated browser traffic. No extra HTTP
compression was enabled. Each reader is fetched once per browser.

| Page | HTML | Reader transferred | Painting transferred | Total bytes |
| --- | ---: | ---: | ---: | ---: |
| LFB1 | 4,519 | 51,874 | 2,236 | 58,629 |
| LFD1 | 4,519 | 0 | 1,489 | 6,008 |
| QFP1 | 4,368 | 51,039 | 4,950 | 60,357 |
| QFP2 | 4,370 | 0 | 890,961 | 895,331 |
| LFB1 again, default camera | 4,307 | 0 | 0 | 4,307 |
| PI01 full panorama | 4,444 | 41,241 | 166,927 | 212,612 |
| PS01 selected region | 4,443 | 0 | 25,823 | 30,266 |

The six saved views matched native RGBA in Chromium and Firefox 162.0.2.
Chromium then disconnected, zoomed and stepped one sample on each page.
Each offline HTML export matched the corresponding CLI file byte for
byte and reopened with the same pixels in a fresh offline browser context.
The suite also exercises corrupted reader and painting bytes, short,
oversized and interrupted painting responses, retries and a mismatched
build-time request. Cache reuse here saves network transfers. Each new
document still instantiates its own decoder. These tests do not measure
mobile energy, WAN latency, or production hosting costs.
