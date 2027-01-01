# Lifeblood embedding kit

A local development build of the [Phasepaint living image programme](../LIVING-IMAGE.md). Build a small static site from the repository root with Node 24.

```sh
node sdk/build.mjs /tmp/paint
python3 -m http.server 8080 --bind 127.0.0.1 --directory /tmp/paint
```

[Open North Mole](http://127.0.0.1:8080/) or [play the timed recording](http://127.0.0.1:8080/take.html). Copy the generated directory to any static site and embed a painting with two tags.

```html
<script type="module" src="/paint/element.mjs"></script>
<phase-paint src="/paint/base.pp" detail-src="/paint/north-mole.pp" autoplay></phase-paint>
```

Try `mail.pp`, `field.pp` or `light.pp` as a single `src` without `detail-src`. Add a `poster` image URL for loading and error fallback. Give the element a block layout and constrain the canvas width with site CSS. For the interactive panorama with camera controls use the [static gallery](../web/exhibit/).

The element waits for visibility, honours reduced motion, provides a play button and releases its renderer on removal. Drifting Static starts paused. Loss of a graphics context suspends drawing. Restoration rebuilds the renderer from retained assets and resumes the local position. The host can listen for `error` and `detailerror`. After a page reload, offline use requires a local copy or a host-managed cache.

North Mole starts with moving water. Load detail adds the lamp and signal motion. The example uses two complete, compatible layered editions. It checks dimensions, cadence and clock names, then draws at the current sample before releasing the prior renderer. The author is responsible for preserving the meaning of the clocks. The base is 2,083 bytes, the full edition 2,246. Fetching both costs more than loading just the full edition. The [progressive compiler](#progressive-layered-playback) can reuse the opening edition for the upgrade.

For large PN01 scenes the static web component supports [optional parallel playback](panorama/#parallel-browser-playback) and a paired timing page.

For a gallery of downloadable paintings, [share a reader across static
pages](STATIC.md). Each profile has one cacheable runtime. Visitors can
save their current view as an offline HTML file. The same publisher
supports [optional layered upgrades](STATIC.md#progressive-layered-editions).

## Dedicated browser playback

Use the built SDK's `playback.mjs` when a page also runs expensive tasks.
A dedicated module worker owns the transferred canvas, decoder, clock,
wake deadlines and retained pixels. The page sends controls and receives
replies. Normal draws require no messages or pixel copies to the page.

```html
<canvas id="mole" aria-label="North Mole"></canvas>
<button id="toggle">Play</button>
<script type="module">
  import {playback} from '/paint/playback.mjs'
  const view = await playback(document.querySelector('#mole'), '/paint/north-mole.pp')
  const button = document.querySelector('#toggle')
  button.onclick = async () => {
    const state = await (button.textContent === 'Play' ? view.play() : view.pause())
    button.textContent = state.playing ? 'Pause' : 'Play'
  }
</script>
```

The example starts paused. Use a fresh canvas with no prior context.
`thread` defaults to `auto`. Unsupported transfer, blocked construction or
worker module startup failure selects the same playback code on the main
thread. Choose `worker` to require transfer or `main` to avoid it. Check
`view.thread` for the actual host. Admission errors propagate to the
caller. After transfer, replacing a failed or closed reader requires a
fresh canvas. Use `onError` for asynchronous runtime failures and
`view.close()` or the supplied abort signal when removing the view.

The source is a URL relative to the document or a Uint8Array. The SDK
accepts LFB1, LFD1, QFP1, QFP2 and PN01 through the portable CPU path.
Set `limits.maxPixels` explicitly to request retained updates for layered
and indexed paintings. The optional `work` object applies the same
playback limits as `preflightPlayback`. Validation precedes canvas transfer
and each change of request. A rejected request leaves playback intact.
The module loads runtime dependencies from the SDK's own directory.

```js
await view.set({sample: 288n, outputWidth: 384, outputHeight: 192,
                phases: {swell: [1, 2]}})
const {record, events} = await view.pause()
await view.set(record)
const {pixels} = await view.snapshot({pixels: true})
```

`set` replaces the whole request or restores PR01. It preserves playing
intent except at the last sample. Pause records elapsed time even inside
a held pose. A snapshot identifies the current drawn or frozen state
and optionally reads back RGBA. Avoid requesting pixels in a frame loop.
Visibility changes freeze elapsed playback while the document is hidden.
Context restoration invalidates retained damage and repaints the selected
view. Hosts handle scrolling visibility and removal. At most 32 worker
commands can be outstanding. Optional `trace` records the first N draws
(up to 65,536). Snapshot fields `samples` and `times` pair sample numbers
with submission completion in milliseconds relative to the Unix epoch
using each context's performance time origin.

Run `node sdk/check-playback.mjs` with the native reader built. This checks
the installed browser modules against fresh native processes across five
formats, including phase holds, cropped views, rejected changes, and
maximum sample requests. The harness injects document visibility and
worker context events and checks the restored pixels. The context test
clears the worker canvas. It does not force a physical GPU reset.

### Playing a timed recording

Run `node sdk/build.mjs /tmp/paint` and serve that directory over HTTP.
Open `take.html` to play North Mole with two camera cuts and independent
clock holds. The example uses a 2,246-byte painting and a 504-byte TK01
recording, excluding shared player files. Both files also work with the
[native reader](native/USING.md#play-a-recording-over-one-connection).

```js
const view = await playback(canvas, './north-mole.pp', {
  take: './north-mole.tk', maxTakeBytes: 4096,
  limits: {maxPixels: 96 * 48}
})
await view.play()
await view.seekTime(8000000n)
const {timeUs, wakeUs, record, events} = await view.pause()
```

The optional `take` is a URL relative to the document or a Uint8Array.
The host loads it once. The same scheduler runs on the main thread,
a dedicated worker or a shared worker. The caller retains its input
array. Pass an initial `timeUs` in unsigned microseconds as a BigInt or
safe integer, default zero. Omit `request` when opening a recording.
`view.info.takeCount` reports its key count. The entire recording must
bind to this exact painting. The player checks future camera budgets
before attaching the canvas. For panoramas it tries the full motion
envelope first, then checks individual held poses if necessary.

* `seekTime(us)` jumps directly within the recording. The last timestamp
  is 2⁶⁴ − 1. Playback keeps its current intent unless it reaches that
  timestamp. The last key stays selected as free clocks continue.
* `previewTime(us)` coalesces pending worker scrubs like `preview`.
  Use `seekTime` for the final position. A rejected seek preserves the
  previous request. `set` and `preview` switch to ordinary painting
  playback. A timed seek returns to the loaded recording.
* During timed playback `timeUs` identifies the selected request.
  `wakeUs` is the next absolute recording timestamp requiring attention
  or null when no wake remains. The ordinary sample deadline field is
  null. A snapshot observes the last resolved position. Pause to resolve
  the current instant even during a long hold. PR01 stores the resolved
  pixels' inputs. Keep the recording and `timeUs` to resume its future
  edits. Use `playAt` and `pauseAt` in page milliseconds as usual.
* The player schedules the earlier of the next recording key and the
  painting's event-aware deadline. A late host jumps to the current
  position. Events describe membership at that position. A host that
  needs every crossing must track skipped events separately.

Each recording has an 8 MiB limit. For URL input the pool reserves
the entire per-view `maxTakeBytes` ceiling, default 8 MiB. Array input
reserves its exact byte length. Set the pool's separate `maxTakeBytes`
to budget several simultaneous views. The default pool total is 8 MiB
and zero disables recordings. `pool.stats().takeBytes ?? 0` reports held
reservations. Credit returns on release. This is a retained wire budget
and excludes temporary fetch buffers, JS objects and display surfaces.

### Keeping a recording offline

A single HTML file carries the painting, its timed recording and a copy
of the player. Build a North Mole reader opening at the second camera cut
and open it directly from disk in a modern browser.

```sh
node sdk/build.mjs /tmp/paint
node sdk/offline.mjs --take /tmp/mole.html /tmp/paint/north-mole.pp /tmp/paint/north-mole.tk 8000000
```

The optional last argument is an unsigned 64-bit time in microseconds.
The reader starts paused. Seek in either direction, or pause and press
**Bookmark in address bar**. Save that URL to reopen the recording at
the same time, with all subsequent edits intact. A bookmark points at
the local file and needs updating if the file moves.

Choose **Save position** for a [48-byte TM01 file](media/TK01.md#tm01-recording-position).
Use **Open position** in the matching offline reader, even after moving
the HTML file. The reader pauses at the saved time. A mismatched recording
or damaged position leaves playback alone. The address bar bookmark is
separate and only changes when explicitly requested.

Under **Save for another player**, save both the painting and recording.
The third button saves a PR01 snapshot for a player that only needs the
current view. Compare the two native paths at the bookmarked time.

```sh
sdk/native/out/mole painting.pp --resume-take recording.tk position.tm > timed.rgba
sdk/native/out/mole painting.pp --request view.pr > paused.rgba
cmp timed.rgba paused.rgba
```

For a custom host, import `saveTakeMark` and `restoreTakeMark` from
`take.mjs`. They use Web Crypto. Keep the validated take bytes unchanged.

```js
const position = await saveTakeMark(take, (await view.pause()).timeUs)
// In a fresh session with the same painting and recording
await view.seekTime(await restoreTakeMark(take, position))
```

The Node API is `offline(painting, null, {take, timeUs: 8000000n})`.
It accepts one portable CPU edition and its matching TK01, TD01 or TC01
recording. Both export and opening validate the recording and future
camera budgets. The page uses the shared playback scheduler on the main
thread. Keep the original data files for preservation. The HTML includes
executable player code and should only be opened from trusted sources.

Run `FIREFOX=firefox node sdk/check-offline-take.mjs` with Playwright,
Chromium and a built native reader to compare frames, event membership,
bookmark restoration and downloads. Set `CHROME` to a system Chromium
if needed. Omitting `FIREFOX` runs the Chromium checks alone.

### Resuming a synchronised gallery

A [TG01 position](media/TK01.md#tg01-synchronised-gallery-positions) keeps
separate times for up to 128 recordings. Five members take 732 bytes.
The site supplies the original assets and a fresh canvas per view.

```js
import {recordingGallery} from './recording-gallery.mjs'
import {playbackPool} from './playback.mjs'

const pool = playbackPool({
  workers: 2, maxDecodedBytes: 80 * 1048576,
  maxBytes: 72 * 1048576, maxPixels: 2 * 3440 * 1440, maxTakeBytes: 16 * 1048576
})
const gallery = await recordingGallery([
  {key: 'harbour', canvas: left, source: harbourBytes, take: harbourTake},
  {key: 'train', canvas: right, source: trainBytes, take: trainTake}
], {pool, position: savedBytes})
await gallery.play()
// On a user action, before leaving the page
const position = await gallery.save()
await gallery.close()
pool.close()
```

All assets and positions are Uint8Arrays. For the first opening omit
`position` and optionally give each entry an initial `timeUs`. The host
may supply per-entry playback settings under `options`. The default
aggregate asset limit is 64 MiB, configurable with `maxBytes`. Pool
limits separately bound resident views. Without a pool the normal
playback worker selection applies.

Await one command before the next. The gallery starts paused. `play()`
sets a shared page clock, including across hidden intervals. `pause()`
freezes every view at one logical instant. `save()` also pauses.
`snapshot(key, {pixels: true})` inspects one active view. A command
failure closes the group to avoid continuing out of sync. Call
`close()` to release views. The host owns the pool and persistence.

The default restore requires all rows. Pass `allowMissing: true` to
open a subset and inspect `gallery.missing`. The next save includes
the absent recordings with elapsed time applied. Even in this mode
a supplied revision mismatch fails before any canvas transfers. A later
decoder or device failure can consume canvases, so retry with fresh ones.

#### Recovering a display

`gallery.checkpoint()` returns fresh TG01 bytes immediately, including
during playback. It uses the host clock and never waits on workers.
This is the requested logical position. A busy renderer may still be
showing an earlier frame. Persist checkpoints outside the browser process
if recovery must survive the loss of that process.

When a worker fails or its pool shuts down, the gallery freezes once
and calls `onError(error, position)` with a private copy. If a pause
or save was underway the position uses its original stop time. In other
cases it uses the host time at failure detection. Explicit close and
abort also preserve a checkpoint and skip the failure callback.

```js
// After failure or an intentional close, supply the same assets and
// new canvases. Use freshEntries() again for every admission attempt.
const replacement = await gallery.reopen(freshEntries(), {pool: nextPool})
await replacement.play()
```

Reopening waits for release of the original views and starts paused.
The old object keeps the frozen position even if admission fails. Its
default pool, asset budget, missing-member policy and error handler carry
over. Pass a new signal if needed. To use the main thread, pass
`{pool: null}` and set each entry's `options.thread` to `'main'`.
The host chooses when to swap canvases into the page.

Use `playbackPool({responseTimeoutMs: 5000})` to detect a worker that
stops answering without reporting an error. The timeout covers startup,
commands and shared-port release. It is disabled by default. Choose a
value that accommodates the slowest expected decode and browser scheduling
delay. An expired request retires its entire worker and releases all
reservations on that worker. Other workers remain available. No timer
runs for idle views. A silently stopped worker with no pending requests
is detected when the next request goes unanswered. Host suspension can
delay timers, so this setting provides no real-time guarantee.

For storage-only work, `saveGalleryMark(entries)` binds asset bytes and
times without decoding them. `restoreGalleryMark(entries, position)`
returns a Map named `times` and an array named `missing`.
`advanceGalleryMark(position, elapsedUs)` returns a new file.
Run `node sdk/check-recording-gallery.mjs` after building the native
reader to compare fresh Chromium processes with native and Python playback.

#### Keeping recordings across a browser restart

The optional browser module `gallery-store.mjs` stores a complete gallery
and its TG01 position in IndexedDB on the current origin. The host chooses
the slot, when to save, and when to remove it. The decoder performs no
storage operations. Use a secure browser context with Web Crypto.

```js
import {installGallery, readGallery, galleryWriter} from './gallery-store.mjs'
import {recordingGallery} from './recording-gallery.mjs'

// Once, after the reader elects to keep this gallery
await installGallery('wall', entries)

// On a later visit to the same origin
const saved = await readGallery('wall')
if (!saved) throw Error('Gallery no longer on this device')
const views = saved.entries.map(e => ({...e, canvas: makeCanvas(e.key)}))
const gallery = await recordingGallery(views, {position: saved.position})
const writer = galleryWriter('wall', saved.revision)
await gallery.play()
// At a host-selected checkpoint, without pausing playback
await writer.save(gallery)
```

Installation snapshots the supplied painting and take bytes, validates
each take with the portable session and admits its future cameras before
writing. The default combined asset budget is 64 MiB. Pass `maxBytes`
to install and read to change it. Installation also accepts `position`
for a complete existing TG01, or initial `timeUs` values on the entries.
Only keys and media bytes persist alongside position metadata. Provide
fresh canvases, runtime, rendering limits and host settings on reopening.
Decoding and hashing can require additional working memory.

A slot key contains 1–128 ASCII letters, digits, dots, underscores or
hyphens. Use `installGallery(key, entries, {revision})` to replace an
existing slot. `removeGallery(key, revision)` deletes its media and
positions together. `commitGallery(key, revision, gallery.checkpoint())`
saves a position and returns the new revision. Each operation compares
the expected revision inside its write transaction. A stale writer gets
`PP_STALE_GALLERY`. Read again and decide which display should continue
before writing. The store requests strict durability and acknowledges
only after transaction completion. It keeps one previous position.
If the latest position fails validation, `readGallery` can return the
previous one with `recovered: true`. A successful save repairs the slot.
Keep a separate copy of the original media.

The writer serializes commits and retains only the newest waiting
position. Superseded callers share the result of that waiting save.
Unchanged positions preserve the revision. A failed write rejects both
active and waiting callers. The writer keeps its last successful revision
for retry. No periodic task is installed. Save during use and await the
result before relying on a checkpoint. Page shutdown may interrupt a
pending save. Storage denial, eviction and private browsing can limit
availability. The store covers media only. A host that needs a completely
offline cold start must also supply the page and shared player locally.

Run `node sdk/check-gallery-store.mjs` with a built native reader,
Playwright and Chromium. It interrupts a disposable browser profile
during an uncommitted deletion. A new process receives only shared
player files from the test origin and compares the stored views with
native output. The suite also races writers, corrupts a position, aborts
a save, injects a quota failure and retries. This tests browser-process
loss on one system. It provides no evidence about physical power loss
or a particular device's eviction policy.

### Starting a gallery without a connection

The static wall player keeps its own browser runtime as well as paintings
and recordings. Build it into an empty, dedicated directory. Use a second
directory for the North Mole example so only the player goes on the server.

```sh
node sdk/build-wall.mjs /tmp/phasepaint-wall
node sdk/build.mjs /tmp/phasepaint-examples
python3 -m http.server 8787 --bind 127.0.0.1 --directory /tmp/phasepaint-wall
```

1. Open `http://127.0.0.1:8787/` in a browser with service workers,
   IndexedDB and Web Crypto. Choose **Keep player offline** and wait
   for confirmation.
2. Select both `north-mole.pp` and `north-mole.tk` from the examples
   directory in one file selection. The wall accepts up to five pairs
   totalling 64 MiB. Matching basenames become TG01 keys. The player
   reads the files locally and starts paused.
3. Play and pause, or use **Save position** while playing. Wait for
   confirmation before closing. Stop the server, exit the browser,
   restart it and open the same address with the same profile.
4. Choose **Download backup** to save all pairs and the current position
   in one [ZIP](media/TK01.md#gallery-backup-interchange). On another
   installed wall with an empty gallery, select the ZIP in the file picker.
   The wall stores each identical painting once by default. Choose **Include
   full copies for older players** before downloading for older readers.
   Playback opens paused. If only the media went missing, a matching ZIP
   or the original pairs recover the position still saved on the device.
   With both stores empty, the ZIP supplies the position.
5. **Remove gallery** clears this directory's saved recordings, paintings
   and positions after confirmation. The shared player remains installed.
   Browser site data controls can remove both.

For deployment use HTTPS, serve `index.html` at the directory URL,
and serve JavaScript modules with a JavaScript MIME type. Keep service
worker scope dedicated to the player. Use the directory URL including
the trailing slash, without a query string. A new hostname, port, path
or browser profile selects different storage. The host can also call
`buildWall(directory, hostFiles)` with a trusted map of root-level
filenames to bytes, including `index.html`. A custom page handles its
own registration of `./wall-worker.js` and storage controls.

The build lists every cached file and its SHA-256 integrity value.
Installation adds one verified batch to a versioned cache. A new release
waits for old clients to close before retiring their cache. A bad update
leaves the previous release in service. The worker serves only the listed
GETs and the directory navigation. It leaves range requests and unrelated
paths alone. The availability check verifies cache membership. A missing
file can be restored online if the same release is still served. Clearing
or evicting the player cache can prevent an offline launch. Keep the
original media independently of browser storage.

Run `node sdk/check-wall.mjs --cross` with Playwright, Chromium, Firefox,
Python 3 and the built native reader. Chromium rejected a corrupt install,
repaired a missing file and retained a working release across a corrupt
upgrade. Two cold starts ran with the server stopped. The check cleared
the media store, then both stores, and exercised damaged and valid ZIPs.
Python verified all eleven files. A fresh Firefox profile imported the
Chromium download, played, saved and restarted with its origin stopped.
All 35 Chromium and 15 Firefox displayed frames matched native RGBA
across five CPU formats. Run without flags for Chromium or use
`--firefox` for direct paired-file import in Firefox.

Use `node sdk/check-wall.mjs --relay` to route the Chromium download
through both the [native reader](native/USING.md#play-a-browser-gallery-zip)
and the [standalone Python reader](independent/README.md#open-a-browser-gallery-directly)
before Firefox opens it. Both readers advance every member by 123.456789
seconds. The test compares each ZIP against the JavaScript encoder byte
for byte, imports native output into Firefox and restarts after shutdown.

Add `--shared` to `--relay` to exercise two different views of North Mole
and compare both download options. The SDK writer keeps the full-copy
default for existing callers. Use `galleryBackup(entries, position,
{shared:true})` for the [shared layout](media/TK01.md#shared-painting-references).
The reader accepts both. Limits count the resolved size of each pair.

The stock build measured 314,820 bytes across 26 files before HTTP
compression, excluding paintings and recordings. Explicit storage clearing
simulates loss. Device pressure, physical migration, mobile energy and
operating system restarts still need measurement.

### Sharing workers across paintings

Use `playbackPool` for several visible canvases. Each view retains its
own scene, decoder memory, clock and command queue. The pool assigns a
new view to a fresh worker until the worker limit is reached, then to
the worker with the smallest total pixel reservation by default. A busy view can
delay others on that worker. The existing element and dedicated playback
API keep their own scheduling policies.

```js
import {playbackPool} from '/paint/playback.mjs'

const pool = playbackPool({
  workers: 2, maxViews: 16, maxPixels: 16 * 137 * 55,
  maxBytes: 16 * 4096, maxDecodedBytes: 16 * 8192
})
const limits = {maxPixels: 137 * 55, maxBytes: 4096, maxDecodedBytes: 8192}
const views = await Promise.all([...document.querySelectorAll('canvas')].map(
  (canvas, i) => pool.open(canvas, '/paint/north-mole.pp', {
    limits, request: {sample: BigInt(i * 35), outputWidth: 137, outputHeight: 55}
  })
))
await Promise.all(views.map(view => view.play()))
```

Per-view limits reserve their whole amounts at admission. Use explicit
limits to fit more than one view. Unspecified per-view limits reserve
3,440 × 1,440 output pixels, 36 MiB of wire data and 35 MiB of decoded
data. Pool defaults are two workers, 16 views, 3,440 × 1,440 aggregate
pixels, 36 MiB wire and 70 MiB decoded. A request over any limit rejects
before fetching or transferring its canvas. A pool requires workers.
`pool.stats()` returns current worker and view counts plus the totals
reserved under each limit. These counts exclude Wasm arenas, canvas
copies, runtime modules and JS overhead. Measure peak process memory
separately. A pixel reservation alone cannot predict drawing time.

The pool reserves four bytes per declared view pixel for each pending
`snapshot({pixels:true})`, even when the current output is smaller.
This covers resizes queued before a snapshot. The aggregate
`maxReadbackBytes` defaults to four times the pool pixel limit. Set it
to zero to disable pixel copies while retaining state and control calls.
Excess requests reject before dispatch. Check `pool.stats().readbackBytes`
for outstanding reservations. A reply or session release returns credit.
The caller owns delivered arrays and must budget for any it retains.

For a foreground view that must remain responsive during a sibling's
long draw, pass `exclusive: true` to `pool.open`. Open it before the
other views. It reserves one physical worker until close. If all
workers are occupied, the request rejects before fetching the painting
or transferring the canvas. A pool consisting entirely of exclusive
workers also rejects new shared views. All views share the pool's
memory and readback limits. This separates worker queues. The page
thread, hardware and operating system remain shared.

A view normally admits 32 commands in flight. At capacity it can
still accept a pause if none is pending, and one visibility update.
While that update is pending, the host retains the latest visibility
state and sends it on acknowledgement if it differs. At most 34
messages are outstanding. Pause follows admitted edits in order.

Use `await view.close()` before spending its budget again. An opening
view accepts an abort signal. A sibling can keep playing while the
worker aborts the fetch, releases the decoder and acknowledges closure.
Closing the last view terminates the worker. A worker crash closes its
own views and leaves the other workers running. `pool.close()` ends
every session, rejects pending commands and prevents new admissions.

A worker shares in-flight and completed downloads of SDK runtime bytes
(up to 1 MiB per runtime). Its last waiting consumer can cancel a download.
A failed download is retried on the next request. Painting inputs and
pixel buffers remain separate. In the Chromium check, 16 simultaneous
32 × 32 views used two workers across all five portable CPU formats.
Enabling runtime sharing reduced Lifeblood module requests from 13 to
two. Both workers also loaded one indexed module each. These counts
come from intercepted browser requests with caching disabled. They
are not wire-byte savings for a site with a warm HTTP cache.

Run `node --test sdk/playback-pool.test.mjs` for budget boundaries,
crash isolation and cancellation races. `node sdk/check-playback.mjs`
compares each view against native output and exercises a stalled
download, rejected edits, view replacement and shutdown with work
in flight.

### Recording an editable take

For [resident playback](media/TK01.md#resident-native-playback), keep
`phasepaint-render scene.pp --take-stream route.tk MAX_PIXELS` open.
Send eight-byte times and schedule the next request from each reply.

[TC01](media/TK01.md#sparse-performances-and-layout-choice) stores changes
per held clock. Pass `'auto'` to minimize raw size or a synchronous scoring
function to select by compressed transfer size.

[TD01](media/TK01.md#dense-performances) shares one camera and clock list
across a dense recording. Select it with the fifth argument to
`compilePerformance`. Existing callers keep TK01.

[TK01](media/TK01.md) stores successive cameras and named phase holds
as directly seekable views. Time jumps are explicit. A pan leaves the
free clocks running at their original cadence. The JavaScript, native
Blood and standalone Python readers can seek without replaying earlier
frames. See the [authoring example](media/TK01.md#authoring).

### Scrubbing a portable view

Use `view.preview(request)` during a pointer drag and `view.set(request)`
for a committed edit. Both take complete requests. This example uses
a paused North Mole view and a slider from 0 to 99.

```js
const request = () => ({
  sample: 310n, outputWidth: 256, outputHeight: 140,
  phases: {turn: [slider.valueAsNumber, 100]}
})
slider.oninput = () => view.preview(request()).catch(console.error)
slider.onchange = () => view.set(request()).catch(console.error)
```

A continuous burst submits one preview and keeps one waiting copy.
New input replaces the waiting copy. A superseded call resolves to
`null`. Submitted calls resolve to their normal playback state or
reject on error. Only dispatched requests reach scene validation.
A subsequent explicit command, including a pixel snapshot, sends the
waiting preview ahead of itself in order. Shutdown rejects unfinished
work. Use `set` for every edit that must be recorded. With tracing
enabled, submitted worker edits include the same timing fields as
pause. Their timers start at dispatch, excluding any wait in the page.

The Chromium and Firefox worker checks send 128 previews in a single
turn for each of five CPU formats. Each burst drew the first and last
positions. All ten trailing snapshots matched native replay, including
events. The test deliberately reads back before awaiting the edits.
Pointer streams spanning multiple turns may show intermediate poses.

Run `PP_EDIT=1 PP_SECONDS=2 node sdk/bench-playback-pool.mjs` to compare
one shared worker with a second worker reserved for North Mole. Each
fresh Linux Chromium instance submits 60 explicit camera changes, seeks
and phase holds at a target 30 per second. The host waits for each reply
and catches up if delayed. Four 256 × 140 siblings play during editing.
All 240 edit records and event lists matched the SDK reference. The
five final views in each run matched native pixels and events.

| Workers | Median edit ms | p95 edit ms | p95 dispatch ms | Ready browser PSS MiB | Page peak MiB | Sibling poses missed / 98 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Shared | 0.4 | 105.4 | 104.8 | 328.1 | 177.0 | 68 |
| Exclusive | 0.4 | 46.5 | 46.1 | 463.8 | 193.2 | 11 |
| Exclusive | 0.4 | 0.5 | 0.0 | 488.5 | 191.1 | 0 |
| Shared | 0.4 | 22.4 | 22.1 | 490.3 | 198.2 | 5 |

The 95th percentile of worker service was 0.4–0.5 ms. Delays before
the handler ran dominated the slower runs. Page peak measures the
renderer process through pause. PSS covers the browser processes once
at readiness. Both memory ranges overlap, so the incremental cost of an
exclusive worker remains uncertain. Varying workstation load also
precludes a speed ranking. These are command timings. They exclude
waiting to issue each edit and physical presentation.

### Ten paintings in a browser

Run `node sdk/bench-playback-pool.mjs` with Linux Chromium and
`sdk/native/out/mole` built. Each fresh browser opens two 256 × 140
views of each portable CPU format. The panorama views show water and
the overview. Arguments select worker counts, with zero giving each
view its own worker. The default sequence is `2 0 0 2`. Set `PP_SECONDS`
to change the five-second observation window. JSON lines include each
view's ready time, missed poses and late submissions.

| Workers | First / all ready ms | Page peak MiB | Browser PSS MiB | Play through pause ms | Missed poses of 605 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2 | 11300 / 13520 | 225.3 | 356.5 | 5004 | 41 |
| 10 | 788 / 1395 | 310.8 | 567.7 | 5004 | 105 |
| 10 | 1487 / 2488 | 313.1 | 595.7 | 19398 | 309 |
| 2 | 6800 / 9787 | 225.3 | 354.6 | 5420 | 221 |

The original process ended after three complete rows. The last row
ran separately with the readback budget enabled. Snapshot copying
occurs after timing. All 40 paused pixel digests and event lists agreed
with fresh native processes. Setting `PP_BAD_PIXEL=1` caused a mismatch
as expected. There were four intercepted Wasm requests per pooled run
and eight per dedicated run, with no new requests during playback.

Ready time starts after importing the SDK. Page peak is the renderer
process Linux VmHWM through pause. PSS apportions shared pages across
processes and is sampled across Chromium once when all views are ready.
The two pooled runs used less memory and opened more slowly here.
Heavy workstation contention delayed even the pause timer. Compare
only the first five seconds of each view's sample timeline for missed
poses. Replay counts runs of pixels and events skipped in the submission
trace. Display presentation, portable device power and a reliable speed
ranking remain open.

### Placement by expected drawing time

A host can supply `demand: {drawUs: 1500, drawHz: 24}` in the last
argument of `pool.open`. Use a representative draw duration in
microseconds and expected draws per second, including any held poses
in the rate estimate. Both must be positive finite numbers. The pool
sums the products rounded up to whole microseconds per second and
chooses the least loaded worker. Unknown views use the current
gallery's estimated work per reserved pixel. Ties use pixel count,
then view count. Open demanding views early. A view keeps its original
estimate and worker until release. Estimates affect placement alone.
Every memory and playback work check still runs.

For diagnostics, `view.lane` identifies the worker within its pool.
Set `trace` to a positive sample capacity to receive `drawUs` alongside
`samples` in snapshots. Durations include resizing, drawing and the
next-change query. They end before physical presentation.
`startup.dispatchMs` measures open-message transit and scheduling after
worker startup, `sourceMs` covers acquiring input and loading the reader,
and `decodeMs` includes runtime acquisition and opening the edition.
These elapsed intervals can include time spent waiting on unrelated work.

Run `PP_BALANCE=1 PP_SECONDS=3 node sdk/bench-playback-pool.mjs 2 2`
to place both panoramas on one worker by pixel count, then feed the
first run's measured means and replayed pose rates into a fresh pool.
The mean excludes the cold draw when later submissions exist.

| Placement | Panorama workers | Missed poses / 365 | Slowest pause reply |
| --- | --- | ---: | ---: |
| Pixels | 1 and 1 | 2 | 4.3 ms |
| Timing hints | 1 and 2 | 19 | 2.9 ms |

All 20 paused frames and event lists matched native playback.
The overview draw averaged 5.62 ms then 18.24 ms on this busy host.
These two runs do not establish a playback improvement. The fixed
replay in `playback-pool.test.mjs` applies each set of draw costs to
both placements. Summing mean time times requested pose count on the
busiest worker gives 595 vs 420 ms with the first costs and 1742 vs
1318 ms with the second. This estimates work distribution only.
The model omits queueing, simultaneous deadlines and interference
between workers.

### Starting several views together

After opening paused views, choose a start on the page's monotonic clock.
The same call works for main-thread, dedicated and pooled CPU playback.

```js
const start = performance.now() + 100
await Promise.all(views.map(view => view.playAt(start)))
```

Each view begins from its own current sample at its own rate. For an
independent gallery try `view.playAt(start + 4 * index)` to spread work.
Keep the same timestamp for coordinated views of one painting.
The promise acknowledges the command. A future start holds the current
pose. A delayed command catches up directly to the elapsed sample.
Convert between page and worker clocks using their time origins.
Pass a finite nonnegative time in milliseconds. Calling `playAt` again
while playing rejects. Pause cancels the start. Setting a new request
while playing starts it immediately. Visibility and context suspension
freeze the position. A start still in the future survives restoration.
If it passed during suspension, playback resumes from the frozen sample.

For a shared exhibit, use `await view.playAt(start, {follow: true})`.
Give each late arrival the same start timestamp and its original request
at that timestamp. A follower keeps its time origin through visibility
changes and canvas loss. On return it evaluates the elapsed sample
directly, including any fractional interval left before suspension.
The browser's monotonic clock drives this mode. A reload needs a new
mapping from the host's clock to page time. A saved PR01 contains the
requested sample and holds, without the host's clock policy.

Hidden views defer the initial draw, edits and canvas restoration until
visible. An explicit pixel snapshot can materialize a pending frame.
Pause while hidden retains the suspended position. Both pause and
`set` detach a follower from the common clock. A later `play()` resumes
locally. Program events give membership at the evaluated sample. No
event history is emitted for skipped samples.

To stop several followers together, capture the page timestamp once.

```js
const stop = performance.now()
const states = await Promise.all(views.map(view => view.pauseAt(stop)))
```

Choose a time between the shared start and now. Each worker rounds
the two page timestamps to integer microseconds, subtracts them, and
adds `floor(elapsedUs × hz / 1000000)` to its starting sample with
integer arithmetic, saturating at the last unsigned 64-bit sample.
Even a worker that drew past that instant can return to it. A suspended
follower updates its saved request and draws when visible. Use ordinary
`pause()` to stop at the worker's local handling time instead.

With tracing enabled, a worker's `pause()` or `pauseAt()` reply includes
`timing.dispatchMs` from sending to worker receipt, `serviceMs` for
command handling including a final draw if due, and `roundTripMs`
through receipt by the page. Dispatch includes message transport and
queueing. The remaining `replyMs` includes serialization, return
transport and time waiting for the page to handle the reply. Clock precision can round short intervals to zero. The
ten-view benchmark records these fields under each row's `command`.

Run `FIREFOX=$(which firefox) node sdk/check-playback.mjs` with Chromium
and the native reader available. Chromium and Firefox 162.0.2 each
opened five CPU formats on two workers. Three views followed through
a simulated visibility change, one joined while hidden and one joined
late. Draw counts remained fixed between hidden snapshots. Ordinary
pauses fell within the send and reply interval allowing one sample and
5 ms for clock precision. A second pass rewound every view to exactly
250 ms from its start, with command delivery deliberately staggered.
Fresh native processes matched all 20 pixel buffers and event lists.

In one loaded Linux run the longest ordinary pause round trip was
7.4 ms in Chromium and 2206 ms in Firefox. The longest shared pause
round trips were 9.5 ms and 382 ms respectively. The two passes do
different work and load varied sharply. The selected sample survived
that delay. Input responsiveness under contention, physical scanout
and real OS suspension need separate measurement.

### Isolating slow controls

The [worker control check](check-worker-control.mjs) deliberately blocks
the worker shared by a panorama and a layered painting. A second worker
has an exclusive reservation for the same layered painting in another
encoding. The test queues 32 snapshots on the blocked worker, checks
that a 33rd rejects and asks both paintings to pause at the same instant.
It releases the first worker only after the exclusive view answers and
at least 60 ms have passed. Both saved requests must match sample 310,
each other’s pixels and events, and fresh native renders.

A separate check holds the page thread for 60 ms after the worker posts
its reply. The two stalls must show up in dispatch and reply time
respectively. The test uses shared memory and isolation headers on a
loopback test page only. Normal embedding needs neither. The barriers
verify which queue can still make progress. They give no upper bound
on latency under operating system or hardware contention.

One Linux run of `FIREFOX=$(which firefox) node sdk/check-playback.mjs`
gave the following times in milliseconds with the deliberate stalls.

| Browser | Blocked worker dispatch | Exclusive pause round trip | Blocked page reply |
| --- | ---: | ---: | ---: |
| Chromium | 94.78 | 0.23 | 88.91 |
| Firefox 162.0.2 | 70.44 | 0.54 | 95.18 |

### Controlled deadline replay

`PP_REPORT=1 node --test sdk/gallery-clock.test.mjs` runs the session
scheduler with a virtual clock per worker and fixed draw durations from
the second ten-view run. Each worker services callbacks in due-time
order. A three-second window uses two 24 Hz views, six 12 Hz views
and two stills. Initial painting finishes before playback. Staggered
starts and pause requests are four milliseconds apart. An expired pose
has no completed draw within its interval. Queue time ends when the
worker begins handling pause. Reply time includes the final draw if due.
The table reports the worst pause for each condition.

| Draw cost | Starts | Placement | Expired poses / 362 | Queue ms | Reply ms |
| --- | --- | --- | ---: | ---: | ---: |
| Recorded | Together | Pixels | 0 | 23.50 | 24.90 |
| Recorded | Together | Timing | 0 | 14.15 | 18.36 |
| Recorded | Staggered | Pixels | 0 | 10.24 | 18.24 |
| Recorded | Staggered | Timing | 0 | 1.05 | 18.24 |
| Double | Together | Pixels | 82 | 47.00 | 49.80 |
| Double | Together | Timing | 0 | 28.29 | 36.72 |
| Double | Staggered | Pixels | 85 | 40.30 | 48.30 |
| Double | Staggered | Timing | 0 | 6.09 | 36.49 |

The replay also checks 1.5× draw cost. These are simulated periods,
with ideal timers and a 60 Hz frame callback. The live paintings had
365 observed pose runs. Real interrupts, browser message transport,
shared hardware and compositor scheduling remain outside this model.
The default stays pixel-based while measured costs vary across devices.

### Paired worker timing

Add `--bench` and repeat with `--bench --reverse` to change startup
order. Two canvases share a Chromium page, with one reader per thread.
Each starts North Mole at sample 287 and submits a 137 × 55 view for
30 seconds. The reference replay counts 361 distinct runs of identical
pixels over 4,320 samples. The test compares submission sample numbers
to those runs and checks the paused pixels and events natively.

The loaded pass attempts 72 main-thread blocks starting at 79 ms,
recurring every 413 ms and ending 110 ms after each target start.
A late callback shortens or skips the block. The test records the actual
intervals. A worker submission counts as inside only if its timestamp
is over 1 ms from both ends of a block. Neither the interval nor the
submission timestamp establishes physical display timing.

| Startup order | Actual blocks | Main / worker poses missed | Main / worker submissions inside blocks |
| --- | ---: | ---: | ---: |
| Main first, no injection | 0 | 275 / 201 | 0 / 0 |
| Main first, loaded | 29 | 230 / 162 | 0 / 39 |
| Worker first, no injection | 0 | 13 / 2 | 0 / 0 |
| Worker first, loaded | 12 | 305 / 293 | 0 / 21 |

Both loaded pairs started within 0.5 ms of the page's start command.
The first no-injection pair took 100 ms to acknowledge startup. The
workstation was heavily shared, with large differences even between
unmodified trials. Sequential trials were also inconclusive. The
worker submitted during page stalls, but it can still miss most poses
when the host is saturated. Use the paired run on a dedicated device
before choosing a default. Compare actual displayed frames and energy
separately. The existing element keeps its own scheduler.

## Progressive layered playback

Use the static builder's two North Mole editions or supply your own LFB1
or LFD1 files. Node 24 and Python 3 build a new directory. Serve its files
from an ordinary static site. The Python compiler stays on the authoring host.

```sh
node sdk/build.mjs /tmp/paint
node sdk/progressive.mjs /tmp/paint/base.pp /tmp/paint/north-mole.pp /tmp/paint-detail
python3 -m http.server 8080 --bind 127.0.0.1 --directory /tmp/paint-detail
```

Open [the local page](http://127.0.0.1:8080/) and choose **Load detail**.
The opening edition plays independently. The compiler checks both programs
with Blood and requires matching dimensions, sample rate, title and ordered
clock names. Authors must also preserve the meaning of each clock.

The generated element specifies the full `detail-src`. When the
[LFR1 patch](../blood-native/transport/REVISIONS.md) and its gzipped reader
together cost less than a gzipped full edition, the compiler adds
`detail-patch`, `detail-base`, `detail-pin` and `detail-full`. The last three
contain SHA-256 digests of the opening file, patch and complete target. Serve the HTML and modules
from a trusted origin. The browser uses Web Crypto on HTTPS or localhost.
Keep the binary files byte-exact. HTTP content encoding may compress
`detail.pp` during transfer.

On demand the component checks the base and looks for a same-origin
HTTP cache entry for the full edition. A matching digest lets it skip
the delta, particularly after a previous fallback. On a miss it loads
the patch reader and delta and reconstructs the exact `detail.pp` bytes
locally. This edition uses
uncompressed DATA inside PP01. Saved views bind to the generated files,
which can differ from the input files. Keep those generated editions for
native replay. The browser retains the opening file until switching, and
temporary expansion and validation consume extra memory.

A missing patch, wrong digest or unavailable Web Crypto triggers
`patchfallback` and a request for the full edition. If that also fails,
the opening remains live and **Retry detail** becomes available.
With Web Crypto available, fallback files must match `detail-full` too.
Without it, the full file uses ordinary SDK validation only. The switch
draws the current sample with the applied crop, output size and clock holds.

North Mole used 2,083 bytes for the opening, 523 for the patch and 1,219
for the gzipped patch reader. The alternative full edition was 6,356 bytes
or 2,234 gzipped. The cold upgrade therefore saves 492 bytes under these
compression assumptions before HTML attributes, headers and extra requests.
The combined opening and upgrade cost more than going straight to full
detail. The [loopback measurements](PROGRESSIVE.md) include first motion, cold
and warm body bytes, interrupted downloads and renderer peak memory.

Pass `--worker` before the two input paths to reconstruct detail in
a temporary module worker. The compiler counts the gzipped worker in
its transfer comparison and writes `detail-worker` on the element when
a patch still saves bytes. The browser starts one worker alongside
the patch transfer. It sends a copy of the compressed opening and
transfers the patch buffer. The worker returns the full PP01 buffer
by transfer and terminates. The main thread checks the final digest,
opens the program with Blood and commits the new frame.

If worker construction throws, the player emits `workerfallback` and
tries reconstruction on the main thread. Failure after startup takes
the full-file fallback. Removing the element cancels the transfer and
terminates the worker. Use `detail-worker` for larger editions where
[draw gaps during reconstruction](PROGRESSIVE.md#worker-reconstruction)
matter. Main-thread reconstruction remains the default. The same
attribute enables [worker gzip expansion](#worker-gzip-expansion)
for a compressed full detail edition, even without a patch.

Run `node sdk/check-progressive.mjs` with the native SDK built. It checks
a truncated patch, unavailable full edition, corrupt patch, renamed base,
delayed retry across play and pause, and exact native replay. A tiny
painting exercises direct delivery when the patch would cost too much.

### Device budgets during progressive delivery

A host can set its playback limits in the generated HTML. For example,
this budget admits the North Mole base and declines its detailed edition.

```html
<phase-paint src="base.pp" detail-src="detail.pp" autoplay
  playback-limits='{"maxPixels":1152,"maxSpans":258}'
  detail-work='{"maxSpans":259,"maxSourceWrites":14615,"maxWakeEdges":130,"maxWakeSpans":704}'>
</phase-paint>
```

The compiler supplies `detail-work` and reports both editions' bounds.
A cost above the host limit skips even the worker and patch download.
Missing or understated hints still go through the decoder's work checks.
A rejected upgrade emits `detailerror` with code `PP_WORK_LIMIT` and keeps
the base playable. Reconstructing an over-budget edition from a valid
patch never triggers another download of the same edition.

`playback-limits` enables bounded portable playback. Use integer counts
for `maxPixels` (1 through 4,953,600) and `maxSourceWrites`. Layers and
indexed CPU playback also accept `maxSpans`, `maxWakeEdges` and
`maxWakeSpans`. PN01 accepts `maxEdges`. Omit unused limits. Invalid
keys and incompatible profiles produce an error. For a fresh view the
element fits the output before sizing the canvas. A saved PR01 view
must fit exactly. Pixel and operation budgets do not bound total browser
memory, transfer bytes or elapsed time.

## Transfer a view between a website and native playback

A static site can open a [PR01 view](media/PR01.md) saved in the
offline reader. Keep the matching painting beside it.

```html
<script type="module" src="/paint/element.mjs"></script>
<phase-paint src="/paint/fjord.pp" view-src="/paint/window.pr"></phase-paint>
```

The first draw uses the recorded sample, crop, output dimensions and
clock holds. Play advances the free clocks. Add `autoplay` to start
immediately when visible and motion preferences allow it. The recorded
output takes precedence over automatic quality and width selection.
The host reads up to 3,632 bytes for the view. A mismatched or invalid
record triggers the element's error and poster fallback.

For an indexed or layered painting, add `quality="auto"` and give the
portable element a layout width to start with a smaller output grid.

```html
<phase-paint portable quality="auto" render-width="800" src="/paint/light.pp"
  style="display:block;width:100%;aspect-ratio:1720/720"></phase-paint>
```

At opening the host multiplies the element's CSS width by device pixel
ratio and caps it at the authored width and `render-width`. It rounds
the proportional height to the nearest pixel. Without a layout width
it uses the window width. The camera still covers the full picture.
The host retains that grid when parked and restored. A later CSS resize
doesn't change the recorded output. Use `setView` for another grid
within the admitted budget. Source-sized layered patches fall back to
drawing when the destination is smaller. Explicit playback limits still
apply. Omitting automatic quality keeps the original default.

#### Responsive CPU playback

Choose `quality="responsive"` for a gallery card that can grow into
a full-width view. This selects portable playback. Give the element a
layout width independent of the canvas's intrinsic size.

```html
<style>
  phase-paint { display: block; width: 100% }
  phase-paint canvas { display: block; width: 100% }
</style>
<phase-paint src="/paint/light.pp" quality="responsive" suspend-after="5000"></phase-paint>
```

For layered and indexed editions the element observes width and window
resize events. It samples the latest size on the next visible draw,
including when paused or holding a pose. Zero-width layouts are ignored
after opening. Changes while parked wait for restoration. Seeks and
phase edits preserve automatic sizing. Loading a recorded view or
committing an explicit `setView` or `restoreView` pins its output grid
for that session. Ordinary size changes reuse the open scene.

With a playback policy, the host checks candidate grids before resizing
the canvas. A gallery lease also caps the output at its existing pixel
reservation. Set an explicit `maxPixels` at opening to reserve room for
a larger display. The default gallery reservation only covers the initial
output. A fitted candidate may be smaller than the original card.

`node sdk/check-responsive.mjs` compares the saved request and every
tested output with native Blood while disconnected in Chromium. It
checks a held North Mole, the indexed lighthouse, a 60,000-pixel limit
and a gallery reservation. Each visible paused resize submitted one
frame. The hidden resize submitted none before restoration.
`FIREFOX=firefox PP_REPEATS=1 PP_FIT=1 node sdk/bench-restore-gallery.mjs`
also checks a live resize from 120 CSS pixels to a capped 335-pixel
output on stock Firefox over loopback.

On the local indexed run a 335 × 140 view used 17,301,504 Wasm bytes.
At `37c200f`, growing to 1720 × 720 took 20–23 ms to submit and raised
the arena to 26,673,152 bytes. Shrinking retained the larger arena.
A paused `element.trimScratch(24 * 1024 ** 2)` released 9,961,472 bytes
before the next draw. This measures linear memory, excluding the canvas,
browser overhead and garbage collection. The call requires a safe
nonnegative integer of extra bytes available for rebuilding the index.
It returns zero during playback, seeks or suspension, on unsupported
renderers, or under a gallery lease or explicit linear-memory limit.
Use it on a private renderer (`suspend-after`) after leaving fullscreen.
See [releasing indexed scratch](#releasing-indexed-scratch) for the
temporary allocation and next-draw cost.

#### Keeping the picture during memory pressure

Before changing a portable canvas, the element reserves any growing
indexed Wasm scratch or layered patch history. On a failed reservation
an explicit `setView` or `restoreView` rejects with `PP_WORK_LIMIT`.
The current view stays usable. An automatic resize instead emits
`resizeerror` with the error in `event.detail` and keeps the existing grid.
Retries follow after 250, 1,000 and 4,000 ms. A new measured width
replaces this schedule. Hidden cards wait until visible and removing
the element cancels retries. The CSS box can still scale the earlier
picture while waiting.

Hosts managing their own canvas may call
`renderer.reserveView?.(request, patch)` before resizing it. Include the
desired output dimensions. Pass true for projected patch playback.
Discard borrowed memory first. A successful growth can detach old typed
views. This checks grid bounds and reserves Wasm space only. Use the
ordinary scene preflight for work limits. Canvas allocation, host arrays,
graphics context loss and process termination remain separate failure
modes. Initial opening requires enough memory for the first frame.

`node sdk/check-pressure.mjs` denies Wasm growth in Chromium on two
indexed cards and one layered card with a held clock. It compares
the old canvases and saved requests through failure, checks recovered
frames against native Blood, and exercises retry exhaustion, cancellation,
parking and removal while disconnected. Before reservation all three
cards failed fatally under this injected fault.

One local run of 20 alternating group resizes after recovery produced
60 submissions. Median and p95 submission times were 1.9 and 7.5 ms.
From changing CSS to the last of the three submissions the corresponding
times were 31.8 and 48.7 ms. The latter includes layout and scheduling.
These are warm, paused canvases with reusable arenas. Physical display
timestamps and real device memory pressure remain unmeasured.

#### Indexed fullscreen submission

The browser SDK supplies a speed-optimised Blood module as `pack.wasm`.
The compact offline reader keeps the size-optimised build. Both use
the same sources and exports. The SDK element also requests
`scene.createRenderer({canvas,indexedCanvasOnly:true})`. On an indexed
CPU canvas this makes `draw(request)` return undefined. It wraps a full
1720 × 720 Blood frame in ImageData for synchronous submission, saving
one 4,953,600-byte staging copy. Crops and resampling still use the
transfer path. Supplying a destination retains the ordinary fill and
return contract. Canvas implementations may still copy during upload.

Run the two commands below from the repository root with Chromium and
the native SDK example available. Profiling times a fresh page per run,
from the first fitted card to its first full grid at sample 617. The
card and full pixels are checked against native PR01 replay outside
timing. Omit `PP_PROFILE` for the wider lifecycle tests.

```sh
PP_PROFILE=9 node sdk/check-responsive.mjs
PP_PROFILE=9 PP_WASM="$PWD/web/runtime.wasm" node sdk/check-responsive.mjs
```

Local Chromium medians in milliseconds, with direct submission in both
runs. Unpacking counts Blood chunk calls during opening. It excludes
gzip, network and host validation. Only the last three columns describe
the resize. Submission includes the draw and upload.

| Blood build | Raw bytes | Unpack | Index | Full draw | Canvas upload | Submission |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Speed, opt 3 | 50,825 | 7.7 | 5.9 | 11.6 | 1.6 | 13.4 |
| Size, opt z | 39,458 | 11.6 | 7.8 | 16.8 | 1.6 | 18.9 |

The memory growth call itself rounded to zero. First writes to new pages
are included in the draw. An earlier five-page run with staged submission
and opt z spent 1.4 ms copying and 21 ms submitting. Load varied across
runs. A separate speed build series reached a 19.1 ms median, so these
results give no sustained 60 Hz or physical presentation guarantee.

Use `portable` without `view-src` to start from the default view and
enable saving. Both forms use the portable reader for LFB1, LFD1,
QFP1, QFP2 and PN01. Indexed playback uses Blood software projection.
Panoramas can use workers. The same attributes also work for the two
trusted SP01 extensions with WebGL2. Use the [GLES3 reader](spatial/#replay-an-embedded-view)
for native replay of those views. The standalone CPU reader covers the five portable formats. The
[offline page](#offline-spatial-playback) can include both graphics extensions.

After `viewready`, call `element.saveView()` to obtain a fresh Uint8Array
of PR01 bytes. The call throws before a portable frame is available.
The player advances the saved time through held poses and retains the
last submitted view during an unfinished frame change. Loading a detail
edition emits `viewready` again and binds new saves to the detail file.
The host decides where to store those bytes. For example, a save button
can download the current view.

```js
const painting = document.querySelector('phase-paint')
const button = document.querySelector('#save')
painting.addEventListener('viewready', () => { button.disabled = false })
button.onclick = () => {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([painting.saveView()]))
  link.download = 'window.pr'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
```

Replay the downloaded file with the same edition on a disconnected host.

```sh
phasepaint-render fjord.pp --request window.pr > window.rgba
```

## Switching paintings without losing the current view

For partial panorama loads, [selectRegion](panorama/#move-a-mounted-painting-between-regions)
uses the same first-frame handoff as selectScene. It can start on an empty
visible element and supports grouped whole-file hosting or HTTP ranges.

After `viewready`, call `selectScene` on a visible portable element.
The active painting keeps its controls and clock while a candidate loads
and draws into a detached canvas. The candidate takes over only after its
first successful submission. The element then emits `viewready` and the
promise resolves to the submitted sample as a BigInt.

```js
const home = painting.saveView()
try {
  await painting.selectScene('/paintings/fjord.pp', {view: '/views/fjord.pr'})
} catch (error) {
  if (error.name !== 'AbortError') console.warn(error.message)
}
// Later, with the original package available as a Uint8Array
await painting.selectScene(homeBytes, {view: home})
```

The source and optional PR01 camera each accept a URL string or Uint8Array.
The element snapshots byte inputs at call time. Omit the camera to start
at the new painting's default view and sample zero. Play or pause changes
during the load carry through to the new view. Static profiles stay paused.
A failed selection rejects the promise and leaves the original controls,
frame and save binding intact. Pass an AbortSignal in `signal` to cancel.
A newer selection, removal or loss of visibility aborts pending work.
Changing attributes still restarts the element from its markup. Selection
is scoped to the current mounted session and leaves `src` and `view-src`
unchanged.

Keep the media and camera bytes in the host for disconnected use. Load
the required decoder modules before disconnecting. The element reuses
successfully loaded Wasm assets during the session. A new renderer type
may still need its first asset or module fetch. Selection supports single
editions without progressive detail attributes. Gallery reservations must
cover both paintings through the swap. Insufficient source or resident
space rejects with `PP_WORK_LIMIT` so the active painting can keep running.

Run `node sdk/check-selection.mjs` with the native example built. It checks
failure at first draw, bad media, mismatched records, cancellation, stale
responses and both gallery limits. Offline switches across all five portable
formats compare saved camera bytes and canvas pixels with native replay.

## Preparing a collection before disconnecting

Use the [coverage planner](panorama/#plan-an-offline-selection) to frame
and export a navigable subset of an indexed panorama. It runs locally
and shows the storage change for each shot before downloading the file.

For multiple views of a single panorama, [prepare a regional collection](panorama/#navigate-an-offline-collection).
The element can then find a covering member from world coordinates.
Use the general collection below when selecting paintings by name.

A host can prepare up to 128 paintings without displaying any. Use a
secure context with Web Crypto, the full SDK build and a visible element
with a layout size. The element can start empty.

```html
<phase-paint portable style="display:block;min-height:180px"></phase-paint>
<script type="module">
  import {prepareCollection} from './element.mjs'
  const book = await prepareCollection([
    {key:'mole', src:'north-mole.pp'},
    {key:'fjord', src:'fjord.pp'}
  ], {maxBytes: 8000000})
  await document.querySelector('phase-paint').selectFrom(book, 'fjord')
</script>
```

Each entry needs a unique string `key`, a scene `src` and optionally a
PR01 `view`. Use URL strings from a trusted host or Uint8Array inputs.
Byte inputs are copied before the first await. The loader opens one scene
at a time, validates supplied cameras and prepares the CPU decoder assets.
It returns a handle only after the whole collection succeeds. Missing
assets, invalid cameras, exceeded limits and failed identity checks reject
the promise. An optional `signal` cancels preparation. Pass `limits` for
per-scene decoder limits. Each element still enforces its own playback
and gallery budgets at selection time.

`book.bytes` charges every scene and camera plus each required Wasm asset
once. The default `maxBytes` is 64 MiB. This excludes SDK scripts, transient
decoder allocations and the active element's own copy. `book.keys` preserves
order. `book.id` is the lowercase SHA-256 digest of the UTF-8 JSON string
produced by `JSON.stringify(["Phasepaint collection 1", rows])`. Each row is
`[key, sceneDigest, cameraDigestOrNull]` with lowercase SHA-256 digests of
the original bytes. URLs and runtime versions are outside the identity.
Pass a previously recorded `expectedId` to enforce the same content and order.

Use `element.selectFrom(book, key, {signal})` for any first visit or switch.
The five CPU formats are supported. Prepared panoramas use serial rendering
to avoid fetching worker scripts offline. A handle can serve multiple
elements in this page. `book.close()` retires the handle and leaves the
current paintings running. The collection lives in memory until closed
or discarded. A page reload requires preparation again.

Run `node sdk/check-collection.mjs` to prepare all five formats, disconnect
before first display and compare each view with native Blood output.
The check also exercises a second host, missing media and Wasm, a one-byte
shortfall, mutated caller buffers, wrong cameras and reordered entries.

## Carrying a collection across browser restarts

Build a self-contained HTML reader from a trusted local list. The list
uses the same ordered keys and optional PR01 cameras as the web host.
Paths resolve relative to the list. This example uses the standard SDK
outputs and opens each painting at its overview.

```sh
node sdk/build.mjs /tmp/phasepaint-site
cat > /tmp/phasepaint-site/list.json <<'EOF'
[
  {"key":"North Mole","src":"north-mole.pp"},
  {"key":"The Passing Light","src":"light.pp"},
  {"key":"Fjord","src":"fjord.pp"}
]
EOF
node sdk/offline.mjs --collection /tmp/phasepaint-site/list.json collection.html
```

Append a new directory name after `collection.html` to also write a
[data-only collection](independent/#reopen-a-collection) with starting
positions for native Blood and Python replay.

Add `"view":"window.pr"` to an entry for an authored camera, sample and
clock holds. The builder checks every supplied pairing before writing the
file. It accepts 1–128 entries and at most 64 MiB total of painting and
camera data before base64 encoding. The two fixed Wasm modules and player
scripts are embedded separately. This route covers the five CPU formats.

Open the HTML file directly in an offline browser with Web Crypto. Choose
a painting from **Collection**. Returning to a painting recalls the last
submitted camera, time and holds. **Save positions** downloads a small
JSON file. After a restart use **Resume positions** to load that file.
The reader checks the ordered collection identity and validates the
requests before replacing the current set. The HTML itself stays unchanged.

Each member and camera has a separate digest. A damaged painting is
disabled. The reader tries the next entry on startup and can resume the
remaining saved positions. A damaged bundled camera opens its painting
at the overview. These checks cover accidental data corruption. Open only
trusted reader files because HTML includes executable code.

`node sdk/check-offline-collection.mjs` uses fresh disconnected Chromium
processes to compare all five formats against native output, round-trip
positions and exercise wrong identities, duplicate records, damaged media
and a damaged camera. The check requires the native example.

## Seeking in an embedded painting

After `viewready`, a host can control a `portable` or `view-src` element
without replacing its source. For example, freeze a frame, save its
camera and time for a second machine, then resume playback.

```js
painting.pause()
await painting.seek(18446744073709551600n)
const moment = painting.saveView()
painting.play()
```

`seek(sample)` takes an absolute sample in the painting's timebase.
Use a nonnegative safe integer or a BigInt through 2⁶⁴−1. Invalid samples
reject with RangeError. A seek preserves the camera and fixed clocks
and normally preserves the play state. Reaching the final sample stops
playback. Seek back and call `play()` to continue.

Await the returned promise for the submitted sample as a BigInt.
A hidden element waits for visibility. During a worker draw, saves still
describe the last submitted view. A newer seek, source replacement or
removal cancels a pending seek with AbortError. An already running worker
may finish its submission before the replacement draws. A scrub control
should handle that cancellation. To capture exactly the requested sample
even on a slowly changing painting, pause before seeking.

`node sdk/conformance.mjs` checks 20 offline jumps against fresh native
processes across indexed, layered and worker-backed panoramic playback.
The cases include backward seeks from the maximum sample, named holds
and cropped outputs. A controlled delayed draw checks replacement while
the renderer is busy.

## Changing the view offline

Once a portable element emits `viewready`, use `setView(request)` to
replace its sample, camera, output size and clock holds together.
Use `restoreView(bytes)` for a PR01 Uint8Array saved from the same
edition. Both return a promise for the submitted sample. For example,
show a detail of The Bells of Hestvik while holding the boat in place.

```js
painting.pause()
const previous = painting.saveView()
await painting.setView({
  sample: 331n,
  viewport: {x: 23920, y: 18360, width: 10240, height: 5600},
  outputWidth: 256, outputHeight: 140,
  phases: {boat: [2, 7]}
})
// Later, return to the original view on the same canvas.
await painting.restoreView(previous)
```

The request is complete. Omitted values default to sample zero, the
whole world, output at viewport size and no holds. Specify the output
when a viewport exceeds 3,440 × 1,440. Both methods copy their inputs
through the PR01 codec before queuing work. Wrong editions, malformed
records and invalid clock names reject without replacing the existing
view. A subsequent seek uses the newly committed camera and holds.
The same visibility and cancellation rules apply as for `seek()`.

An explicit view replaces automatic panorama sizing. The player
checks the panorama's work estimate before accepting a new camera,
including when workers split the drawing. An element opened with
`view-src` and `updates="auto"` also keeps its original output area
as a pixel ceiling. For a larger allocation, open a new element with
a suitable starting view. Layered elements using source-size patches
switch to direct drawing for explicit views. Elements opened with a
saved view and destination patches keep their adaptive updates.

The browser conformance suite changes views on disconnected indexed,
layered and parallel panorama elements. It compares PR01 bytes and
pixels with fresh renders, checks rejection of a different painting's
record, then restores the first view on the same canvas.

## Checking a portable view before drawing

Use `scene.preflight(request, limits)` after `openEdition` with a CPU
decoder, or call `preflightView` on a ready portable element. Supply the
same complete request as for `setView`. Nothing is drawn or queued.

```js
const request = {...painting.inspectView().request, outputWidth: 430, outputHeight: 180}
const work = painting.preflightView(request, {outputBytes: 430 * 180 * 4})
await painting.setView(request)
```

`inspectView().work` and the [Linux reader](native/USING.md#inspect-or-edit-a-portable-view)
report the same quantities. The optional second argument accepts any
subset of the numeric fields for that profile as inclusive integer caps.
Unknown fields, invalid requests and exceeded budgets throw RangeError.
A failed check leaves the visible frame and pending seeks alone.

| Field | Applies to | Meaning |
| --- | --- | --- |
| `outputBytes` | All five CPU formats | Exact packed RGBA8 destination size |
| `maxSpans`, `maxSourceWrites`, `maxWakeEdges`, `maxWakeSpans` | LFB1, LFD1, QFP1, QFP2 | Scene bounds for drawing and deadline queries |
| `writes`, `edges` | PN01 | Projected work for this request, including off-camera contributions to reflections |

`scope` is `scene` for the four scene bounds and `request` for PN01.
Always recalculate destination size after resizing. For PN01 check each
new sample, camera or phase input before relying on its counts. These
one-shot checks do not install ongoing limits. Set `limits` when opening
the edition for persistent limits. The counters exclude decoder memory,
scratch, display resources and scheduling overhead. Trusted shader
extensions have no CPU estimate and report null in the element.

The [portable work rules](media/PLAYBACK.md) define all five profiles.
Use the [standalone reader](independent/#checking-work-before-drawing)
to check estimates or reproduce a fitted request without the SDK.

## Checking every sample before playback

A passing view check may only mean the expensive layers are still
offscreen. For a fixed camera, destination and set of holds, call
`scene.preflightPlayback(request, limits)` or the portable element's
`preflightPlayback(request, limits)`. The arguments and counters match
the single-view API. For PN01, `scope` becomes `playback` and the
bounds cover every sample. The four other CPU formats already report
scene bounds. A host can compare counts before drawing or pass tighter
ceilings as the second argument. Recheck when changing any input other
than the sample.

```html
<phase-paint src="fjord.pp" bounded-playback quality="auto" autoplay></phase-paint>
```

`bounded-playback` selects portable playback and checks the profile
ceilings at startup and on view or hold edits. A rejected edit leaves
the previous view and pending seek intact. For an unsaved PN01 view
with automatic quality, only grids passing the playback check are
eligible, including during recovery to higher resolution. If none of
the full, three-quarter or half grids pass, the element reports an error.
Explicit saved views keep their requested size. Trusted shader extensions
cannot opt into this check.

The [Linux reader](native/USING.md#inspect-or-edit-a-portable-view)
offers `--inspect-playback`. For the 68,800 × 28,800 Hestvik overview
at 3,440 × 1,440 with all clocks free it reported at most 65,652,211
writes and 1,676,242 edges. These are conservative work counts. They
do not establish a frame rate or peak process memory. A failed bound
can include moving objects that never enter the view together, so a
host can still choose ordinary per-sample checks.

To find a smaller destination, call `scene.fitPlayback(request, limits)`.
It returns a detached `{request, work}` without changing the original.
Only the two output dimensions can change. Each candidate passes
`preflightPlayback` before selection. The search starts at the requested
size, decreases both dimensions in sixteenths of the original and halves
the scale below one sixteenth. Dimensions round to the nearest pixel,
with a minimum of one. This chooses the first passing candidate on that
list. Other sizes may fit too. The search stops at 1 × 1. A work or
pixel limit failure carries `code` equal to `PP_WORK_LIMIT`. Invalid
requests and unknown limit names are errors.

The [native fitting API](native/USING.md#fit-a-saved-view-to-a-device)
implements the same grid sequence in Blood. Given the same PR01, profile
and ceilings, `phasepaint-render painting.pp --fit --from view.pr` writes
the same PR01 bytes as `scene.save(scene.fitPlayback(scene.restore(bytes)).request)`.
The native reader can set a packed output byte ceiling for all five CPU
formats and tighter projected write and edge ceilings for panoramas.

## Reading and driving individual clocks

After `viewready`, call `inspectView()` to discover a portable painting's
controls. The returned snapshot includes `format`, `title`, world `width`
and `height`, `hz`, ordered clock names in `clocks`, the play setting
`playing`, the current PR01-compatible `request` and active event names
in `events`. Changes to the returned data do not affect playback.
The [standalone Linux reader](native/USING.md#inspect-or-edit-a-portable-view)
can inspect and edit these same PR01 records offline. It prints samples and
deadlines as decimal strings and omits the browser playback setting.

For example, hold North Mole's light on the first sample of its passing
interval while the water continues to move, then return it to its clock.

```js
if (painting.inspectView().clocks.includes('turn')) {
  await painting.setPhases({turn: [2, 5]})
  console.log(painting.inspectView().events) // ['passing-light']
  await painting.setPhases({turn: null})
}
```

Supply one or more known names. Use unsigned 32-bit integer pairs with
a positive denominator and a numerator below it. A null value releases
a hold. Omitted clocks retain their settings. Each edit preserves the
camera, output policy and timebase. The promise resolves to the submitted
sample. Edits queued together merge their settings, including the camera
or sample of a pending view change. The latest promise wins and earlier
ones reject with AbortError. Invalid input leaves accepted edits queued.

`nextVisualChange` and `nextChange` are conservative absolute sample
deadlines. The latter includes event membership. A null deadline means
no wake is required under the present controls. Neither field guarantees
that a pixel will change at that sample. Reading a snapshot does not
subscribe to events. During a visual hold, read it again at the event
deadline to observe new membership. Visibility suspension still applies.

## Offline reader

Use Node 24 from the repository root to create a file you can open directly
in a browser. The first command builds a reusable reader. The second includes
a painting and the third opens a specific saved view.

```sh
node sdk/offline.mjs reader.html
node sdk/offline.mjs north-mole.html experiments/living/lifeblood/programs/north-mole.qfp.gz
node sdk/offline.mjs window.html harbour.pp window.pr
```

Open the generated HTML file, choose a local painting if needed, then select
Play. Step advances one sample. Seek accepts a decimal unsigned 64-bit sample.
Choosing a PR01 file restores the camera, output size and clock holds. Save
view downloads a PR01 for the exact edition, usable with the
[native reader](native/USING.md#resume-playback). Keep the original media
bytes alongside that record. Opening another edition invalidates the pairing.

Click or tap a detail to centre the next zoom there. With the canvas
focused, use the arrow keys to pan and + or − to zoom. Overview restores
the full world and fitted output. Navigation keeps time moving during
playback. Under **Camera and clock holds**, enter integer world coordinates
from the top left and an independent output size up to 3440 × 1440.
Use a fraction such as 3/7 to hold an individual clock, or clear the field
to follow the scene schedule. Apply view validates the complete edit.
Save view records the applied settings. Discard edits restores the fields.

For LFB1 and LFD1, choose **Keep this view in another edition** to
switch files at the current sample, camera, output size and clock holds.
Select **Stay within current draw and wake limits** to decline editions
that increase any of the four source work bounds. The reader draws the
candidate separately, so both editions can occupy memory during the
swap. These counts do not measure peak memory or frame time. Playback
pauses during the switch and resumes if it was playing and the page is
visible. A failed transfer keeps the previous edition. Save view after
a successful transfer to use the new PR01 in a different player.

Embedding hosts can perform the same [explicit transfer](media/PR01.md#transfer-between-layered-editions)
without the reader UI. Both editions must be open with `openEdition`.

```js
const {request, work} = detail.transferView(base, savedBytes, {maxSpans: 259})
const newBytes = detail.save(request)
```

Playback starts paused. Hiding the page pauses it until you choose Play.
The first overview fits inside 1280 × 720. A saved request overrides that
size. The status shows submitted draws and the next possible change.

The reader checks the initial overview against [all samples](#checking-every-sample-before-playback)
and selects a smaller output if needed. Explicit views keep their exact
dimensions. If just the requested instant fits, the reader offers a
still view. Step and Seek check each proposed sample. Play and the timed
checks stay disabled until a playback bound fits. Select the offered
smaller size to keep the camera, sample and holds, then save the result
for native playback. A failed view load leaves the prior canvas intact.
A running edit that would require still mode leaves playback running.
The optional WebGL2 extensions have no equivalent bound.

The reader uses the SDK's CPU path for QFP1, QFP2, LFB1, LFD1 and PN01.
Bundling adds base64
overhead and keeps an encoded copy of the painting in the document. For
large scenes, carry the reusable reader and the original media separately.

The HTML contains executable SDK code. Use your own trusted build to open
other people's data. A file received as HTML has the usual trust requirements
of an application. The compiler validates an optional request against the
included painting before writing. No server, site cache or external module
is needed. The browser needs import maps, WebAssembly and gzip decompression.

### Compact Blood reader

Choose this export for sending one painting. Use the general reader above
for switching media and transferring views between editions.

```sh
node sdk/offline.mjs --compact north.html experiments/living/lifeblood/programs/north-mole.qfp.gz
node sdk/offline.mjs --compact window.html harbour.pp window.pr
```

The Node API is `offline(bytes, optionalView, {compact:true})`. The
builder validates the actual media profile and any opening PR01. Each
HTML file carries one gzip-compressed Blood Wasm decoder, the necessary
JavaScript modules, and separate base64 data blocks for the original
media and opening view. **Save painting** recovers the original bytes,
including any outer compression. **Save view** exports the current PR01.
The reader needs a browser with gzip streams, Wasm and import maps.
A damaged opening record falls back to the overview with a warning.
A mismatched record at build time fails the export.

Measured file sizes in bytes with the native package fixtures at sample 288

| Input | Media | PR01 | Fixed player | Complete HTML |
| --- | ---: | ---: | ---: | ---: |
| LFB1 | 2,236 | 160 | 70,534 | 73,734 |
| LFD1 | 1,489 | 160 | 70,534 | 72,738 |
| QFP1 | 4,950 | 48 | 69,339 | 76,003 |
| QFP2 | 890,961 | 48 | 69,339 | 1,257,351 |

The general reader has 299,367 fixed bytes in this build. The compact
module and Wasm payloads occupy 63,432 and 62,236 bytes respectively
for layered and indexed media after gzip and base64. The fixed player
also includes the bootstrap, markup, styles and licences. Both complete
players exceed 64 KB before adding a painting. Each binary contributes
four characters per started group of three bytes to the standalone file.
These are local file sizes. A static host can serve the original binary
more efficiently when a shared runtime is already present.

Run `node sdk/check-compact.mjs` with the native reader built. Set
`FIREFOX=firefox` for the additional stock Firefox check and
`PP_ARM_READER` to an ARM64 phasepaint-render executable for QEMU.
Chromium and Firefox 162.0.2 matched all four native frames and event
lists on opening and after restoration. Chromium sought to the last
u64 sample, changed the camera and recovered both binary inputs. Native
Linux x86-64 and emulated ARM64 reproduced the changed camera pixels.
Physical ARM64 and mobile power tests remain open.

### Offline spatial playback

Use `--spatial` to include the reviewed WebGL2 renderer, shader and
Blood palette kernel in the HTML. The first command below builds the
static editions. The second makes a reusable reader and the third puts
The Night Mail in one file. Append a matching PR01 path to start at a
specific camera and time.

```sh
node sdk/build.mjs /tmp/paint
node sdk/offline.mjs --spatial spatial.html
node sdk/offline.mjs --spatial train.html /tmp/paint/mail.pp
```

Open the file directly. No server or network is required. The SP01
descriptor selects one of two built-in works. It cannot provide shader
source. WebGL2 is needed only for these two works. If it is unavailable,
opening one leaves the current CPU painting usable. A lost graphics
context pauses playback. Recovery redraws the saved position.

For SP01 reports, `node sdk/verify-probe.mjs mail.pp playback.json`
uses `sdk/spatial/night-mail` from `sdk/spatial/build.sh`. At each
checked instant it compares a grid of up to 32 × 18 pixel centres with
a fresh native GLES draw. Each RGB channel may differ by one level and
alpha must match exactly. Differences between those locations can go
undetected. CPU reports continue to use full-frame checksums and exact
native comparisons. All timing figures measure submission. The comparison
reads pixels in a separate pass.

Run `node sdk/check-offline-spatial.mjs` after building the GLES reader.
It opens a bundled local file in disconnected Chromium, rejects altered
colour and alpha samples, forces a context loss and switches between
CPU and GPU paintings.

### Portable playback check

From the repository root with the native reader built, run

```sh
node sdk/portable-check.mjs sdk/native/out/check.html
```

Open the resulting file directly in a browser. It includes the ordinary
offline reader, five PP01 editions and the output of 24 fresh native
processes. No checkout, server or report upload is needed on the receiving
device. The check starts with the maximum sample, seeks backwards, exercises
held clocks and compares the saved request bytes, active events and every
canvas byte. Most views use 137 × 55. The panorama also crosses the
waterline at 193 × 81, magnifies an isolated reflection at 199 × 131,
visits the last world pixel at 1 × 1 and returns to the first camera.
The reader stays available after the check.

The builder also cross-checks every native frame and event list with the
standalone Python decoder before embedding it. Headless Chromium and
Firefox 162.0.2 on Linux passed 24 views across QFP1, QFP2, PN01, LFD1
and LFB1. Both rejected a deliberately incorrect reflection width.
Building the same page with the packaged Linux ARM64 reader under
QEMU produced byte-identical HTML to the x86-64 build. The ARM64
package check now compares every request in the kit across both installed
readers and the Python decoder. Set `PP_ARM_READER` to the ARM64 executable
to repeat that comparison with the local x86-64 reader when building the
page. This requires `qemu-aarch64` only on the build host.
The Chromium suite also flips one
readback byte and requires the page to report failure. This tests the
portable CPU profiles on two browser engines. Both use the same Blood
implementation. Physical display timing, external reproduction and GPU
extensions need separate checks.

### Offline CPU checks

Run `node sdk/check-offline.mjs` with Playwright, Chromium and a built
`sdk/native/out/mole`. The test opens file URLs with networking disabled,
compares 35 frames, checks matching and mismatched records, reopens a paused
selection in native playback and in a new bundle, and checks that a static
view advances without extra draws. The same test edits the bottom-right
crop at the final sample, compares native pixels across all five formats and exercises keyboard and emulated touch navigation. Set
`PP_ARM_READER` to an extracted standalone ARM64 reader to compare
those five requests under qemu-aarch64 as well.
Physical phone performance and file-opening policies remain unmeasured.

## Checking playback on a device

For a standalone CPU check, run
`python3 -B sdk/independent/playback.py painting.pp playback.json`.
The [report checker](independent/#offline-playback-reports) can also
repaint all samples covered by a timed sleep with `--scan-holds`.

Open the offline reader, load an edition and optionally a matching PR01,
then choose **Check playback**. The reader pauses, tests the applied view
and returns to the starting sample. Cancel or hide the tab to interrupt.
**Save report** writes a local JSON file containing the starting PR01 bytes,
format, scene rate, timings, deadlines, canvas checksums and active event
names. Keep the matching painting for verification. The report omits device
identifiers and sends nothing. Record the device and browser separately.

From the repository root with Node 24 and a built native reader, run

```sh
node sdk/verify-probe.mjs harbour.pp playback.json
```

An optional third argument selects a trusted native reader executable.
The verifier redraws every sample in the SDK, compares CRC32 of the RGBA
bytes with the report, and checks events, deadlines and draw decisions.
For each sample it launches a fresh native process with the derived request
and compares every output byte and event with the SDK. It holds a bounded
frame at a time. This can take much longer than the device check. CRC32
detects accidental differences. The verifier cannot authenticate a report
or establish that its timings are genuine.

**Check playback** advances one authored sample per animation callback for 60
consecutive samples or through the last unsigned 64-bit sample, whichever
comes first. This deliberately gives every host the same poses. The
first pass records draw submission and the next-change query separately in `drawMs` and `wakeMs`. Older reports contain only their sum. The 95th
percentile uses the nearest rank among submitted draws. Skips have no
submission time. The mean interval measures the spacing of browser
callbacks. Timer resolution can round fast calls down to zero. A second
pass reads the canvas on submitted poses and carries the last checksum
and events across skips. The verifier checks those skips unconditionally.
No physical presentation times, resident memory or energy are inferred.

One local headless Chromium run of `node sdk/check-offline.mjs` used the
137 × 55 views from `native/check-package.mjs` at samples 287–346.
QFP1 was a static control. PN01 used the saved panoramic crop.

| Format | Draws | Skips | Native comparisons |
| --- | ---: | ---: | ---: |
| QFP1 | 1 | 59 | 60 |
| QFP2 | 60 | 0 | 60 |
| PN01 | 60 | 0 | 60 |
| LFD1 | 6 | 54 | 60 |
| LFB1 | 6 | 54 | 60 |

A separate headless Firefox run opened the bundled Hestvik overview
at 1280 × 535 and exported samples 0–59. All 60 matched the verifier.
It drew every sample, with a 72 ms p95 submission and 43.51 ms mean
callback interval. This exceeds the 41.67 ms sample budget at 24 Hz.
Firefox reported a software compositor framebuffer warning. Recheck
on physical displays before generalising this result. See the [subsequent paired runs](panorama/#reusing-fixed-spans) for variability and updated timings.

The suite also exercises cancellation, a final-sample report, a truncated
report, an empty native response, a corrupt skipped checksum, a missing
event and a mismatched edition. These draw counts apply to the particular
cameras and samples above.

### Reusing panorama pixels offline

The single-file reader enables **Reuse unchanged areas** for all five CPU formats.
Clear it for a full draw at every scheduled change. Both modes use
the same PR01 view, clock holds, work limits and wake policy. The
setting belongs to the reader and leaves the saved view portable.
Camera changes, resizing and canvas restoration rebuild the picture.

For PN01 both playback checks begin with a full frame and report the fraction
of submitted output area recomposed. A report's optional `panorama`
object contains `mode` (`full` or `retained`) and `pixelsDrawn`.
Divide by the number of draws times the output width and height.
This counts conservative [clipped regions](panorama/#horizontal-damage),
including unchanged pixels inside them. It excludes later witness
repaints. Changed pixels, canvas upload area and physical display
refreshes are different quantities.

The ordinary JS and Python verifiers check the count against the
dimensions and number of submissions. The optional command below
also repeats the exact sequence of retained draws, checks the total
and compares retained pixels with full draws at witness positions.
It can cost as much as the original render. Use the same reader
revision for this check because the cost heuristic can evolve.
Older reports without work counts still support ordinary verification.

```sh
node sdk/verify-probe.mjs --replay-damage painting.pp playback.json
node sdk/panorama/bench-offline.mjs
PP_REVERSE=1 node sdk/panorama/bench-offline.mjs
```

The [benchmark](panorama/bench-offline.mjs) opens a fresh bundled
file with networking disabled for each mode and checks that the
saved request is unchanged. Set `PP_CLOCK=all` for dense playback,
or supply a single clock name. Two local Chromium 159 runs at
3440 × 1440 followed the boat clock for 30 seconds from sample zero,
holding the other clocks at zero. Each run covered 720 slots at 24 Hz.

| Order | Mode | Draws | Late draws | Past deadline | Median submit | Repainted |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Full first | Full | 671 | 356 | 49 | 29.4 ms | 100% |
| Full first | Retained | 716 | 9 | 4 | 8.9 ms | 3.2% |
| Retained first | Retained | 700 | 48 | 20 | 8.9 ms | 3.2% |
| Retained first | Full | 494 | 402 | 226 | 32.0 ms | 100% |

Each report matched 31 native witnesses. The second retained run
also reproduced its 111,776,028 recomposed pixels on replay. The
second pair ran alongside other tests. Load varied, and these
numbers describe one sparse view in a headless browser. They
cannot establish screen cadence, battery use or gains on dense views.

### Reusing indexed and layered pixels offline

The reader uses `patches:'auto'` with an explicit output pixel limit.
For QFP1, QFP2, LFB1 and LFD1 this enables `renderer.updateView(request)`.
The call returns borrowed RGBA and a presentation plan. Indexed views
use the density estimate and layered views use Blood destination masks.
Call `invalidate()` if the host discards the canvas. A full `draw()` also
resets comparison history. SP01 uses its own graphics backend.

The optional `presentation` report records the mode, `uploadPixels` and
`uploadCalls` for Canvas writes during measurement, including a full
first draw. Headless replay calculates the same rectangles without Canvas.
The count excludes the second pass for witnesses. It measures area passed
to putImageData, which can differ from changed pixels, CPU work and GPU
transfer. The reader also records Wasm linear memory in bytes after the
timed pass. Both modes start from an already displayed view with reuse
enabled. This includes the initial history in both measurements. Canvas
storage, host-side arrays and process memory are separate costs.

The JS and Python readers check report bounds. Use `--replay-damage`
to recalculate retained area and call count from the submitted samples,
and compare witness pixels to unconditional draws. Reproduce the test
using the same planner version. Memory and time remain host observations.

```sh
PP_PROFILE=lfb PP_REVERSE=1 node sdk/panorama/bench-offline.mjs
PP_PROFILE=qfp2 PP_REVERSE=1 node sdk/panorama/bench-offline.mjs
```

The same command accepts `lfd` and `qfp1`. Omit `PP_REVERSE` to run
the full mode first. The default profile remains the PN01 panorama above.

Local Chromium 159, offline at 1280 × 536 for 30 seconds from sample
zero with all clocks running. Each row matched 31 fresh native witnesses.
Retained mode ran first for each profile. Each mode made 360 scheduled
draws. North Mole also held 3,960 samples. Neither run missed a deadline
in this pair.

| Edition | Mode | Area sent | Canvas writes | Wasm MiB | Median submission | p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| North Mole LFB1 | Full | 100% | 360 | 4.125 | 0.3 ms | 0.5 ms |
| North Mole LFB1 | Retained | 1.02% | 4,820 | 4.125 | 0.2 ms | 0.3 ms |
| Long-form QFP2 | Full | 100% | 360 | 25.25 | 7.7 ms | 8.4 ms |
| Long-form QFP2 | Retained | 100% | 360 | 25.25 | 7.9 ms | 8.5 ms |

Counting rows before merging had sent 56.6% of the North Mole area in an
earlier run. In the fixed sample 12 → 24 regression, merging first reduces
686,080 pixels to 5,504. The dense indexed view still submitted every
pixel. Small timing differences in one pair say little about device power
or screen cadence. Before adaptive indexed scratch, the 137 × 55 checks for North Mole
used 1.5625 MiB of Wasm memory and the indexed edition still used 25.25 MiB.

### Adaptive indexed scratch

For CPU QFP1 and QFP2, use `indexedScratch:'adaptive'` with
`openEdition` or `open` when the first camera can be small but the host
needs to support a later full view. The offline reader uses this policy.
When opening without a saved request or choosing Overview, it caps indexed
output width at the canvas CSS width times device pixel ratio, up to 1280.
Saved PR01 dimensions and explicit camera controls always take precedence.

The SDK default `'fixed'` keeps predictable preallocation. Explicit compact
budgets up to 131,072 cells still use shared slots. GPU scanout and older
modules without compact lookup or lazy plate support retain fixed storage.
The policy changes neither the media nor the saved request.

Each adaptive private instance starts with the normal validated index.
Blood's compact lookup uses 12 bytes per sampled centre plus 1,024 bytes.
For a projected grid above 131,072 centres the same arena switches once
to a 1720 × 720 key map and four bytes per sampled centre. An ordinary
full compositor draw needs both entire surfaces. The density probe lives
outside the arena. Growth preserves active clocks, the compact key prefix
and the host's previous output. A failed growth leaves the old view usable.
`surfaceBytes` describes maximum surface payload. `linearBytes` reports
the allocated Wasm pages of the first instance. The renderer keeps its
largest grid until [idle reclamation](#releasing-indexed-scratch) or close.

Run `node sdk/bench-indexed-scratch.mjs` to compare 252 saved requests per
edition, alternating policy order and checking pixels and deadlines.
One local Node 24.22.2 run on the QFP2 long-form fixture gave the following
medians after the first draw of each stage. The initial viewport covered
the entire world. The zoomed pan sampled an 811 × 461 crop.

| Stage | Fixed MiB | Adaptive MiB | Fixed ms | Adaptive ms |
| --- | ---: | ---: | ---: | ---: |
| 358 × 150 overview | 25.25 | 16.56 | 0.538 | 0.537 |
| 358 × 150 aligned pan | 25.25 | 16.56 | 0.532 | 0.662 |
| 358 × 150 zoomed pan | 25.25 | 16.56 | 0.518 | 1.060 |
| 1280 × 536 | 25.25 | 23.31 | 6.644 | 6.650 |
| 3440 × 1440 | 25.25 | 25.44 | 14.449 | 14.580 |
| Return after invalidation | 25.25 | 25.44 | 0.524 | 0.525 |

The maximum returned RGBA and mask payload for the overview was 218,220
bytes in both modes. At ultrawide it reached 19,814,400 bytes. The two
policies can differ by a few Wasm pages at peak because the adaptive
arena starts on a page boundary. Host buffers, Canvas, process RSS and
physical presentation are outside the Wasm figures. The timing covers
headless updates and presentation planning. Chromium also replayed all
126 [camera requests](corpus/) offline with fixed, adaptive and capped
compact storage. Each policy matched the archive digests.

### Releasing indexed scratch

Adaptive indexed and projected layered CPU renderers expose
`reclaimableBytes` and `trimScratch(maxExtraBytes)`. Indexed renderers
retain `trimIndexed` as an alias. The first property counts allocated
scratch space in bytes rounded to Wasm pages.
The second is a synchronous host operation for paused views. It returns
the number of bytes released from the renderer, or zero when there is no
scratch or the replacement index exceeds the supplied headroom. The
optional argument defaults to the largest safe integer. Check for the
method before use on other profiles. Keep the current frame on screen.

```js
if (renderer.trimScratch && renderer.reclaimableBytes >= 4 * 1024 ** 2) {
  renderer.trimScratch(24 * 1024 ** 2)
}
```

Wasm cannot shrink an existing memory. The SDK instantiates the same
compiled module, copies the resident program and calls Blood's index
validator before swapping the instance. It needs no fetch, decompression
or playback history. A failed rebuild throws and leaves the existing
renderer usable. The next update redraws the view in full. Release borrowed
frames when done. Holding a view into old Wasm memory can delay collection.

The offline reader waits five seconds after pausing on a grid of at most
131,072 centres with at least 4 MiB of scratch. It allows up to 24 MiB
of additional Wasm memory for the replacement. Resuming, measuring,
loading a file or losing the canvas cancels the pending timer. Hosts with
little temporary headroom should skip this operation. The budget covers
one replacement arena. Garbage collection controls when pages return to
the system. The canvas, JS arrays and engine overhead have separate costs.

```sh
node --expose-gc sdk/bench-indexed-trim.mjs keep
node --expose-gc sdk/bench-indexed-trim.mjs trim
```

Each process runs three cycles from 358 × 150 to 3440 × 1440 and back
on the long-form QFP2 edition. The benchmark checks the restored PR01,
pixel checksum and deadline, tracks live Wasm memories through weak
references and requests collection between stages. With
`INJECT_RETAIN=1` the trim run deliberately keeps the old memory and
must fail its idle check. A local Node 24.22.2 run produced these ranges.

| Measurement | Keep | Trim |
| --- | ---: | ---: |
| Idle Wasm | 25.44 MiB | 15.94 MiB |
| Resumed Wasm | 25.44 MiB | 16.56 MiB |
| Idle process RSS | 115–135 MiB | 109–129 MiB |
| Idle JS array buffers | 1.28–1.49 MiB | 1.08–1.28 MiB |
| Rebuild time | none | 9.15–9.48 ms |
| First update after pause | 1.29–1.73 ms | 2.05–2.44 ms |

The two Wasm arenas briefly total 41.38 MiB on this fixture. RSS varies
with allocator reuse and collection. This headless run excludes a browser
compositor. Chromium checked the paused canvas, saved bytes and next native
frame after a timed release. The offline camera corpus also passed all 126
requests while dropping scratch every seventh request.

### Releasing layered history

Layered `patches:'view'` renderers and their `'auto'` equivalents support
the same idle API. Use `renderer.memory.linearBytes` for the individual
renderer, including after creating a replacement. Scene metadata still
describes the first instance. For layered views the offline reader uses
the **output** pixel count for the 131,072 pixel idle threshold. An
ultrawide expansion of a small source needs full destination history.

The replacement copies the current resident program and edited ground
into a fresh instance of the same Blood module, validates its layer index
and discards stale damage masks. It preserves edit revisions, including
changes made after the last draw. A sibling view keeps its own history.
The host retains its saved request and visible canvas. Rebuilding is
synchronous. Starting playback cancels the pending timer. A failed
allocation leaves the previous renderer available.

Closing a renderer instead releases its entire Wasm arena once unreferenced.
Keep the scene open and recreate a renderer for the next request.
PR01 records framing and clock holds. A host that needs private ground
edits after close must keep and reapply them. Trimming retains those edits
without a separate host copy.

```sh
for profile in layers indexed
do
  for policy in keep trim close
  do
    node --expose-gc sdk/bench-indexed-trim.mjs "$policy" "$profile"
  done
done
```

The layered benchmark uses North Mole with an explicit clock hold.
Each policy cycles three times through a 358 × 150 view, a 3440 × 1440
view and the small view again. All compare the saved request, deadline,
events and frame checksum. The close timing includes creating a renderer.
The scene and wire data remain resident. A zero in the Wasm column
refers only to the renderer. Timing excludes garbage collection and display.

Local Node 24.22.2 observations, with each row in a fresh process.
Idle RSS ranges cover three cycles. Resume is the median first update.

| Profile | Policy | Idle Wasm MiB | Idle process RSS MiB | Resume ms |
| --- | --- | ---: | ---: | ---: |
| LFB1 | Keep | 20.44 | 88–108 | 0.11 |
| LFB1 | Trim | 1.50 | 69–91 | 0.36 |
| LFB1 | Close | 0 | 72–93 | 1.43 |
| QFP2 | Keep | 25.44 | 113–133 | 2.17 |
| QFP2 | Trim | 15.94 | 108–128 | 2.78 |
| QFP2 | Close | 0 | 90–114 | 112.58 |

The layered trim took a median 0.13 ms and briefly held 21.94 MiB of
Wasm memory. Indexed trim took 12.10 ms in this run. Node reported
0.29–0.49 MiB of idle JS array buffers for trimmed and closed layered
views. A negative control retaining the old layered arena observed
23,003,136 live bytes instead of 1,572,864 and failed the check.
Chromium also preserved paused canvas pixels and matched the next
native frame after the idle timer fired for LFB1, LFD1 and QFP2.
Device-specific collection and presentation latency remain open.

### Pausing without a resident renderer

Choose **Release renderer** in the offline reader to freeze playback
and leave the current picture on the canvas. **Restore renderer**
redraws that exact view and leaves playback paused. **Cancel restore**
keeps it suspended for a retry. The reader also cancels a restore when
the page becomes hidden or loses its canvas. A lost canvas can remain
blank until the renderer is restored.

This option is available for private indexed and layered CPU instances.
A fixed compact indexed slot, shared layered workspace, panorama or GPU
renderer uses a different memory owner. Check for the capability before
releasing a view. Keep the scene open and retain the request in the host.

```js
if (renderer.suspend) {
  renderer.suspend()
  // Later, after the host requests this view again
  await renderer.resume({signal})
  renderer.draw(request)
}
```

`suspend()` returns the released arena size. It drops the renderer's
references to Wasm pages, previous pixels and projection caches. The
scene keeps the input needed to recreate the instance. An edited ground
requires one additional host copy of four bytes per source pixel. The
snapshot preserves its revision and stays private to this view. Saved
PR01 files still exclude those edits. Discard borrowed arrays before
suspension. Garbage collection determines when actual memory returns.

While `renderer.suspended` is true, drawing and queries require a
successful resume. Call `resume` once and await settlement before retrying.
An abort or allocation failure keeps the snapshot. Closing the renderer
during restoration prevents a late result from replacing it. Compressed
indexed reads check cancellation after each gzip output chunk. Synchronous
Blood work cannot be interrupted mid-call. The SDK does no automatic
redraw or scheduling. The first update after resume is a full upload.

```sh
node --expose-gc sdk/bench-indexed-trim.mjs suspend layers
node --expose-gc sdk/bench-indexed-trim.mjs suspend indexed
node sdk/bench-resume.mjs
```

In three cycles per profile on Node 24, weak references reported zero
live renderer Wasm bytes after forced collection while suspended. The
358 × 150 view resumed in 0.93–1.39 ms on North Mole and 45–48 ms on
long-form QFP2. Each run checked request bytes, pixels, deadlines and
events. The loaded scene and host remain resident. Suspension avoids
holding an old arena for rollback during replacement. On failure it
keeps the paused state and needs a retry before drawing again.

Two local offline Chromium 159 runs cleared the 137 × 55 canvas after
suspension, confirmed a blank browser surface, then compared the captured
PNG region with every native RGBA byte. The host timer starts before
dispatching the restore click and ends when the matching capture arrives.
Set `INJECT_PIXEL=1` to force a mismatch.

| Profile | Restore and submit | Matching captured surface |
| --- | ---: | ---: |
| QFP1 | 11.4 ms | 30–31 ms |
| QFP2 | 46.7–47.9 ms | 50–65 ms |
| LFB1 | 1.2–1.3 ms | 31–32 ms |
| LFD1 | 1.3–1.4 ms | 31–32 ms |

Capture includes browser compositing, PNG encoding and communication.
The reader's second animation callback is a separate scheduling observation.
Neither measurement establishes physical scanout or mobile wake latency.

### Offscreen galleries

```html
<phase-paint src="harbour.pp" autoplay suspend-after="5000"></phase-paint>
```

With the element module loaded, this opts into portable CPU playback and
releases a private Wasm arena after five seconds offscreen or in a hidden
document. The delay accepts whole milliseconds from 0 through 2147483647.
Omit it to keep the default residency policy. QFP1, QFP2, LFB1 and LFD1
can release their arenas. PN01 and graphics contexts keep their existing
lifecycle. Portable playback can change backend selection. Private arenas
also forgo workspace sharing between views of the same scene.

The scene, canvas and last submitted request stay available. Visible time
pauses through restoration. Only the latest pending seek is presented.
Initial loads and restores for these elements share two slots per element
module with all [detail upgrades](#concurrent-detail-upgrades). The
oldest eligible job starts first. A load takes a slot before fetching the camera or scene. Leaving
the viewport or hiding the document during startup aborts that attempt
immediately. Returning starts a fresh load. Cancelled work keeps its slot
until it unwinds. Posters and initial loads without `suspend-after` are
outside this queue. Listen
for `residencychange` and read `detail.state` (queued, restoring, resident,
cancelled or suspended). Suspended and resident events include arena
`detail.bytes`. A `restoreerror` leaves the retry button available.
A `suspenderror` reports a failed release.

Run `node sdk/check-gallery.mjs` with the native example built. In three
local Chromium runs ten 137 × 55 views held 34,144,256 bytes of live Wasm
linear memory together. After a 30 ms delay offscreen and forced collection,
no observed Wasm memories remained live. Returning offline restored all ten
in 80–125 ms from scroll request to last frame submission. Every canvas
matched native pixels. The check interrupts ten restores, supersedes a
seek, injects a decoder failure, clears a held frame and removes a view
during restoration. These measurements exclude physical presentation,
process memory and device power.

The same check holds two initial decoders and confirms that the eight
waiting views have made zero camera requests. It interrupts startup by
scrolling away and again with a synthetic document visibility change.

On Linux, `node sdk/check-gallery.mjs --memory` instead starts with the
gallery below the fold. It samples proportional set size (PSS) across
Chromium processes via `smaps_rollup`. Three fresh local headless runs
with the same ten cameras gave these increases over the loaded page
before scrolling. MB are decimal.

| Moment | Browser group | Renderer processes only |
| --- | ---: | ---: |
| Highest observed during entry | 111–113 MB | 67–68 MB |
| Visible after forced collection | 94–96 MB | 49–51 MB |
| Suspended after forced collection | 77–78 MB | 29–30 MB |

Each run sampled startup 21–29 times. Sampling can miss transient peaks
and adds overhead. Browser caches, retained scenes and canvases are all
included. PSS does not identify which allocations account for the remainder.
A limit on concurrent work still allows ten fully resident views.

### Restoring views beside live playback

The element and standalone HTML hosts now schedule fresh browser tasks
during private CPU restoration. The low-level API accepts
`renderer.resume({signal, yieldValidation})`. The optional function
receives no data. It can return a promise and is independent of the
callback used when opening the edition. With no callback, the decoder
keeps its existing scheduling. Cancellation is checked before and after
a pause. A rejected pause leaves the renderer suspended and retryable.

The compressed cursor offers a pause between chunks after roughly
each MiB of decoded data. Indexed views also pause around the Blood
index call. Layered programs from 1 MiB pause after loading and after
indexing. Hosts use `scheduler.postTask` where available and a timer
otherwise. These opportunities let another painting draw. A single
Blood operation still runs to completion.

`PP_REPEATS=5 node sdk/bench-restore-gallery.mjs` opens four paused
views and a fifth animated canvas in each fresh headless Chromium
process. It parks the four, disconnects, reveals them together and
checks that the two-slot queue restores all four without a new request.
Every saved PR01 remains byte-identical and every restored canvas
matches a fresh native render. The gap is the longest time between
live canvas writes spanning the reveal through the first live write
after all four redraw. Times below are medians in milliseconds.

| Four restored views | Scheduling | Live gap | First resident | Last restored write |
| --- | --- | ---: | ---: | ---: |
| Layered | Before, 2873998 | 43.3 | 21.2 | 86.1 |
| Layered | Fresh tasks | 21.8 | 46.2 | 101.3 |
| Indexed | Before, 2873998 | 116.8 | 50.0 | 236.4 |
| Indexed | Fresh tasks | 30.7 | 99.5 | 255.8 |

Restoration took longer, especially to the first resident view. The
visible work saw shorter interruptions. These measurements cover
browser submissions on one machine, with no physical scanout or
power measurements. The 16.7 ms frame target remains open.

When a decoder slot opens, the element considers up to three consecutive
waiting restores. It prefers the largest observed fraction in view,
with ties in arrival order. The observer updates at quarter intervals.
A waiting view can be passed at most twice. Active jobs, initial opens,
detail upgrades and memory admission keep their existing ordering.
`node sdk/check-gallery.mjs` holds both slots, changes visibility while
queued and checks the start order offline. This tests fairness. It
doesn't measure a reduction in total restore time.

Add `PP_STAGES=1` to the restore benchmark to time Wasm calls on the
four returning views. In five local Chromium trials, the median of
the slowest index call per trial was 0.8 ms for layered programs and
4.4 ms for indexed paintings. The corresponding first draws took
0.4 and 10.7 ms. Indexed unpacking averaged 11.3 ms per view across
multiple chunk calls (median of trial averages). These instrumented
times exclude canvas presentation and time spent waiting in the queue.
The unpacking figure covers only `q_chunk`, which layered programs
do not use.

#### Rendering at gallery size

With `PP_STAGES=1 PP_REPEATS=5 node sdk/bench-restore-gallery.mjs`,
compare the default run against the same command with `PP_FIT=1`.
Both use 335 CSS pixel cards. These are medians from a separate local
Chromium series, in milliseconds. The last write is measured from reveal.

| Painting | Output | Slowest first Blood draw | Live gap | Last write |
| --- | --- | ---: | ---: | ---: |
| Indexed | 1720 × 720 | 10.2 | 26.3 | 272.4 |
| Indexed | 335 × 140 | 1.7 | 22.5 | 203.5 |
| Layered | 640 × 360 | 0.5 | 22.3 | 101.3 |
| Layered | 335 × 188 | 0.1 | 22.0 | 100.5 |

The fitted indexed output uses compact Blood sampling. The reduction
in draw time barely changed the layered restore time. Both editions
still decode their complete motion data. The check compares all four
restored canvases against native replay and independently samples
pixel centres from a full native frame. Browser CSS filtering may
look different. No perceptual or energy comparison was made.

Add `PP_DENSE=1 PP_FIT=1` for twice the device pixel ratio, alternating
503-pixel caps and mixed update policies. Set `FIREFOX=firefox` for a
separate capped native pixel comparison on stock Firefox over loopback.
The timed offline series always uses Chromium.

For comparison set `PP_SCHEDULE` to `yield`, `timer`, `background`
or `frame` in the harness. A five-run series with `scheduler.yield()`
still showed 43.6 and 106.0 ms median gaps. Waiting for an animation
frame at every pause gave 16.8 and 31.0 ms gaps over three runs, but
delayed the last restored writes to 218.1 and 473.7 ms.

### Concurrent detail upgrades

Two detail requests per element module may be in flight, including
patch reconstruction, pending decoder admission and presentation.
Further requests wait before fetching or starting a worker. A ready
edition takes one of the two shared decoder slots. Only one detail
decode runs at once, leaving room for openings and restores. The
decoder slot covers validation through first presentation. A failed
patch releases it before fetching the fallback. Removing a waiting
element cancels its place. An offscreen upgrade can be retried when
visible. These limits count jobs. They do not cap aggregate bytes.

A single stalled fetch leaves capacity for later upgrades. Two stalled
fetches can still block all later detail requests. Two sets of source
buffers or patch workers can also coexist, increasing potential peak
memory compared with fully serial upgrades.

`PP_REPEATS=5 node sdk/bench-detail-gallery.mjs` runs four visible
640 × 360 paintings together in a fresh headless Chromium process for
each run. Playwright serves local files with distinct detail URLs.
Each row reports medians of the longest gap across all four canvases
and the time to the last upgraded view. Gaps cover the last write
before the click through observation of completion. They measure
`putImageData` calls rather than physical display times.

| Scheduling | Runs | Raw gap ms | Raw finish ms | Gzip gap ms | Gzip finish ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Previously unrestricted | 3 | 34.3 | 207.9 | 84.1 | 209.8 |
| Two upgrades, cooperative decode | 5 | 26.3 | 230.9 | 42.3 | 213.9 |
| One upgrade, cooperative decode | 5 | 26.0 | 284.1 | 37.0 | 266.8 |
| Two transfers, one upgrade decoder | 5 | 23.8 | 214.1 | 41.2 | 193.1 |

Overlapping transfers reduced the time to the last view in these
runs. The median worst gzip gap increased by 4.2 ms. Reducing the gzip checkpoint spacing
from 1 MiB to 256 KiB with two upgrades gave 42.6 ms and 211.5 ms.
The reader keeps the 1 MiB interval. None of these configurations
sustained a 16.7 ms worst gap. Each final view is replayed with native
Blood and compared by RGBA digest. Separate forced stalls hold the first
download until the three later views finish, and hold the first Wasm
startup while a new base opens. The harness removes a waiting element
both before download and after transfer while awaiting the decoder.

Set `PP_STAGES=1` to instrument only the temporary browser modules.
The following medians sum each interval across four upgrades per run
over five runs. These are elapsed times. Stream reads include waiting
on the browser and scheduling. They cannot isolate inflation CPU time.

| Interval across four upgrades | Raw ms | Gzip ms |
| --- | ---: | ---: |
| PP01 sections including yields | 25.8 | 15.7 |
| Await gzip chunks | — | 56.9 |
| Gzip output checksum | — | 23.8 |
| Copy gzip output | — | 6.3 |
| Wasm instantiation | 3.2 | 2.2 |
| Blood program index | 2.8 | 2.8 |
| Layer summary | 6.2 | 6.3 |

The probes omit downloads, final stream drain, presentation and other
work. The copy probe measures only the streaming path. Read these
intervals separately from the uninstrumented end-to-end timings.


### Worker gzip expansion

For a layered painting with a compressed detail edition, serve the
SDK build including `inflate-worker.mjs` and use

```html
<phase-paint portable autoplay suspend-after="500" src="base.pp"
  detail-src="full.pp" detail-worker></phase-paint>
```

With a decoded size of at least 1 MiB, a temporary module worker
receives a copy of the gzip section after size and package checks.
The private reader above copies each block straight into the Blood
program arena. A single 256 KiB transfer buffer circulates between
the worker and the page. The shared reader also keeps a decoded
array during opening. Browser stream buffers, the compressed copy
and Wasm allocations are additional. Blood indexes the program
only after the decoded length and gzip trailer pass. Saved requests
retain the compressed file identity. Private restore reads the
original compressed bytes locally.

A blocked worker or unavailable module triggers `workerfallback`
and local expansion. Cancellation, malformed output, a corrupt stream
or a crash after the first block ends the attempt. The original view
remains available. The host terminates failed workers immediately.
Plain `detail-worker` releases the worker after every expansion.
The default reader still runs on the page. The SDK's standalone
HTML exports do not need this worker.

The gallery benchmark above also records Linux renderer VmHWM before
the clicks and after all views switch, before pixel readback. Growth
is the difference between high-water marks within each run. These
are process measurements and exclude memory in other processes.
Five fresh Chromium runs per mode, medians across the four-view workload,
gave the following results with memory tracing enabled.

| Detail | Worst write gap ms | Last view ms | Peak KiB | Growth KiB |
| --- | ---: | ---: | ---: | ---: |
| Raw | 32.2 | 199.4 | 304,724 | 75,316 |
| Gzip on page | 38.4 | 179.2 | 304,100 | 75,012 |
| Gzip worker | 22.8 | 248.4 | 287,248 | 58,088 |
| Gzip worker with reuse | 27.9 | 188.5 | 308,864 | 79,828 |

For batches of nearby requests, `detail-worker="reuse"` lets the next
painting borrow a worker that finished expanding a valid gzip stream.
The host module parks at most one worker. It drops handlers referencing
the previous destination and releases the worker on pagehide, after
four completed streams or after 250 ms idle. A delayed browser timer
can postpone termination. The next borrower checks elapsed time too.
The option applies only to gzip expansion. Patch reconstruction still
uses its own temporary worker.

In this run reuse saved 59.9 ms to the final view at the cost of
21,616 KiB extra renderer peak and a 5.1 ms longer worst gap compared
with fresh workers. All four median gaps exceed a 60 Hz frame.
Timing varies across runs. Keep fresh workers for the smallest observed
gap and memory footprint.

`PP_WORKER_TIMINGS=1 PP_REPEATS=5 node sdk/bench-detail-gallery.mjs`
instruments temporary worker sources in a separate series. Median
summed time from construction to handling the first message fell from
81.7 ms for four launches to 14.6 ms for one. The 68 block round trips
totalled 11.7 and 17.0 ms respectively, including scheduling and copying.
These timings use local Playwright routing, without a production CDN
or browser cache. They measure elapsed time and cannot establish CPU
cost or device energy.

The ordinary gallery run also holds a detail decoder open during two
compressed restores. In one run those views became resident after
37.9 and 61.3 ms without further requests. A final disconnected seek
on all three views is compared with native Blood.

Run `FIREFOX=firefox node sdk/check-inflate-worker.mjs` to check
both Chromium and Firefox against native playback, including rejection
one byte below the expansion budget, worker cancellation during the
first block, damaged gzip, premature completion, blocked startup,
midstream failure, recovery and private restore. The same test alternates
paintings on a reused worker and checks cancellation, idle expiry, the
four-stream cap and a synthetic pagehide event.

### Sharing a gallery byte budget

```html
<section data-phase-budget="64000000">
  <phase-paint src="harbour.pp" suspend-after="500"></phase-paint>
  <phase-paint src="mole.pp" suspend-after="500"></phase-paint>
</section>
```

Set the positive integer byte limit before loading. Each descendant with
`suspend-after` joins its nearest budget at open. The limit stays fixed
for that container. Give each element a stable layout size in CSS since
waiting canvases have zero backing pixels. Use single CPU editions
(QFP1, QFP2, LFB1 or LFD1). Optional detail replacement and spatial
extensions are excluded and report an error in this mode.

A view reserves its private Wasm maximum (`scene.info.memory.maxLinearBytes`,
including possible scratch growth) plus eight bytes per output pixel for
the canvas and one RGBA staging plane. Set `playback-limits` with
`maxPixels` to allow a larger camera later. Otherwise the opening pixel
count caps subsequent requests. A view too large to fit alone raises
`PP_WORK_LIMIT`. Views waiting for space retain their source packages,
release their arena and wait in arrival order without occupying a decoder
slot. Suspension drops the canvas backing dimensions and releases the
reservation. Removing a view also returns its space. A visible view keeps
its reservation, so a gallery whose contents all stay visible can leave
later views waiting indefinitely.

The limit covers admitted renderers. Initial validation can transiently
allocate two decoders outside it. Scene data, browser caches, compositor
copies and garbage collection are also outside the accounting.

Run `node sdk/check-gallery.mjs --budget` for one-at-a-time admission,
a one-byte shortfall, resize rejection and offline handoff. With
`--budget --memory` the ten small views fit together under 100 MB.
Three Chromium runs left group PSS 73–79 MB above baseline offscreen,
overlapping the 77–78 MB without surface release. These tiny canvases
total just 301,400 bytes in RGBA. No process memory saving is established.

### Keeping recent views ready under pressure

Inside a resident budget, `suspend-after` sets the longest requested grace
period. An offscreen view can return immediately while its arena and
canvas remain available. When a visible painting needs room, the gallery
releases the oldest hidden views until it has enough space. Returning
views leave the eviction list. If all hidden reservations together cannot
satisfy the first queued request, the gallery keeps them until their own
timeouts or a change in availability. A visible painting keeps its space.

Run `node sdk/bench-scroll.mjs` with the native example built. Three
640 × 360 views of the compressed two-layer pattern share room for two.
After three initial decodes the browser goes offline. Twelve scrolls
alternate between two paintings, switching one member of the pair halfway
through. Each visit seeks to its own sample and checks the canvas against
the native frame digest. The dwell column gives the requested pause after
verification. Timings cover scroll and seek through frame submission.

| Grace | Dwell | Restores per 12 visits | Median submission, two runs | Largest sampled reservation |
| --- | ---: | ---: | ---: | ---: |
| 0 ms | 50 ms | 12 | 22.1–22.2 ms | 8,396,800 B |
| 1 s | 50 ms | 1 | 14.9–15.1 ms | 16,793,600 B |
| 30 s | 50 ms | 1 | 14.3–14.9 ms | 16,793,600 B |
| 150 ms | 250 ms | 12 | 21.4–22.8 ms | 16,793,600 B |

Reservations are sampled after each visit. They exclude temporary
allocations and browser overhead. The short trace shows why grace helps
on quick returns. It gives little reason to keep a long grace on pages
where readers rarely revisit a painting. These local headless Chromium
runs measure neither physical presentation nor energy.

### Limiting simultaneous input bytes

```html
<section data-phase-opening="12000000" data-phase-budget="64000000">
  <phase-paint src="harbour.pp" suspend-after="500"
    playback-limits='{"maxBytes":2000000,"maxDecodedBytes":10000000}'></phase-paint>
</section>
```

For each initial load or restore with `suspend-after`, the nearest opening group
reserves the sum of the input ceilings and any explicit Wasm ceiling before acquiring a
decoder slot or fetching the camera. The example admits one such input
at a time. Set the group limit before loading. Unspecified ceilings are
36 MiB for the scene response and 35 MiB for decoded media. The host checks
response bytes during reading. The media reader checks decompression and
indexed expansion against the decoded ceiling. A reservation that cannot
fit alone reports `PP_WORK_LIMIT`. Aborting a queued card removes its claim.
An active claim lasts until the load or restore finishes or unwinds.
Offline restores reserve the same ceilings even though they have no network cost.

Without an explicit Wasm ceiling this accounts for input sizes only.
Copies, browser decompression buffers, optional upgrades, posters and
retained packages remain outside this sum.
Use the separate resident budget for output buffers and active Wasm arenas.
Run `node sdk/check-opening.mjs` to exercise exact admission, three one-byte
shortfalls and cancellation while the first decoder is held.

### Capping decoder workspace

```html
<section data-phase-opening="28777216" data-phase-budget="64000000">
  <phase-paint src="harbour.pp" suspend-after="500"
    playback-limits='{"maxBytes":2000000,"maxDecodedBytes":10000000,"maxLinearBytes":16777216}'></phase-paint>
</section>
```

The example includes a 16 MiB Wasm allowance during initial decoding and
each restore. Set `maxLinearBytes` on every participating element to include
all their arenas in the opening group. The resident budget still applies
after opening. These reservations overlap during handoff.

In the core API use `privateRenderer: true` and `limits.maxLinearBytes`.
The SDK sets the maximum on the trusted decoder's wasm32 memory declaration
before instantiation. Both shipped Blood decoders start with 17 pages of
65,536 bytes. The cap rounds down to whole pages. It applies to growth
from JS and from Blood's allocator, including before resident admission.
The core also checks the maximum scratch requirement before returning a
scene. Unknown memory layouts fail closed. Use a single private CPU
edition without detail replacement. Each independent instance has its
own ceiling. This does not bound browser process memory or garbage
collection timing.

### Retaining compressed sources offline

```html
<section data-phase-sources="6000000" data-phase-opening="12000000" data-phase-budget="64000000">
  <phase-paint src="harbour.pp" suspend-after="500"
    playback-limits='{"maxBytes":2000000,"maxDecodedBytes":10000000}'></phase-paint>
</section>
```

The nearest source group charges each participating element the actual
scene response length after fetch and before decoding. Use `suspend-after`
and a single CPU edition. Set the limit before loading. A second copy of
the same package costs another reservation. Exhaustion reports
`PP_WORK_LIMIT` immediately because suspended views still need their
packages. Removing an element or replacing its source releases the claim.
A failed open also returns it. This limit excludes transient downloads,
metadata indexes, renderer modules and browser cache entries.

Private CPU scenes expose `scene.info.retainedSourceBytes`. For gzip
LFB1 and LFD1 the stream now fills the final Blood program region directly.
Subsequent views and restores reopen the same immutable compressed bytes
and repeat decompression locally. An uncompressed program keeps the
original wire snapshot. This trades more decoder work on return for less
retained data when the compressed package is smaller.

`node sdk/check-opening.mjs` also tests source exhaustion, reclamation
and two offline restores competing for one opening allowance. In local
Chromium, weak references to observed Uint8Array backing buffers of the
two candidate sizes showed one 2,236-byte North Mole package and zero
6,260-byte program copies after suspension and forced collection. A
deliberately held 6,260-byte control appeared and disappeared as expected.
This observation covers those allocation sizes only.

### What compression costs on return

`node sdk/bench-source-resume.mjs` alternates raw and gzip PP01 packages
in offline Chromium. Three runs on Chromium 159 gave these ranges of
medians for 20 timed restores per source after two warmups. The interval
covers `resume()` only. After each restore a 640 × 360 draw at sample 617
must match the native RGBA hash. Set `INJECT_PIXEL=1` to exercise failure.

| Layered source | Raw bytes | Gzip bytes | Raw restore | Gzip restore |
| --- | ---: | ---: | ---: | ---: |
| North Mole | 6,351 | 2,241 | 0.20–0.25 ms | 0.30 ms |
| Two-layer synthetic pattern | 4,430,003 | 2,633,933 | 2.2–2.3 ms | 19.5–20.5 ms |

The benchmark repacks both editions with identical default metadata.
The larger synthetic input saved 41% in storage while adding roughly
17–18 ms on return. A gallery with frequent scrolling should measure
its actual content before choosing how long to retain a renderer.
These timings exclude presentation and any fetch.

### Ultrawide gallery memory

Run `node sdk/bench-wide-gallery.mjs` on Linux with the native example
built. Use `--reverse` to swap policy order. Four separate 3440 × 1440
backing canvases show QFP1, QFP2, LFB1 and LFD1 at sample 617, scaled
to 430 × 180 CSS pixels each. Each policy starts a fresh headless Chromium.
Both release private Wasm arenas. The second also releases canvas surfaces
under a 300 MB resident budget. The browser goes offline before scrolling
away. The restored RGBA hashes must match native output for all four views.

| Four local pairs | Visible to suspended PSS reduction | Scroll to last submission |
| --- | ---: | ---: |
| Keep surfaces | 80–100 MB | 113–116 ms |
| Drop surfaces | 336–376 MB | 123–133 ms |

One pair ran in reverse order. These are aggregate Chromium process
measurements after forced collection. They include compositor and browser
allocations. The four raw RGBA surfaces total 79.26 MB. The excess cannot
be assigned to a specific browser subsystem from PSS. Submission timing
excludes physical display latency. Neither measurement establishes mobile
energy costs.

### Measuring real-time playback offline

Choose 30, 120 or 300 seconds and press **Measure playback** to run
the applied view at the authored rate. The reader pauses normal playback, measures the scene, checks
selected frames in a second pass and restores the original view. The
test stops early at the unsigned 64-bit sample limit. Cancel or hide the
page to interrupt even a long sleep. Save the JSON report and
run the same `verify-probe.mjs` command as above. The verifier still
reads version 2 reports from 30-second runs. The counters record
timer and animation callbacks during the measurement, including the
final wake and excluding startup and verification. These count browser
callbacks. OS wakeups and display presentation need separate instruments.

The reader uses elapsed time to choose a sample and follows the same
timer and animation callback policy as normal playback. It omits normal
status text updates during measurement. Each row gives the selected
offset from the initial PR01, elapsed milliseconds, time to draw and
query the deadline, and the next required offset within the test window.
A null next offset ends the schedule. The counters distinguish three
ways the host spends the sample slots.

- **Drawn** counts submissions. A late submission finished on or after
  the next sample boundary. Late draws are a subset of draws.
- **Held** counts slots covered by an earlier draw's deadline.
- **Past deadline** counts unsampled slots on or after the scheduled
  wake. A conservative deadline can precede a visible change, so this
  count does not establish how many distinct images a viewer missed.

The timed reader splits past-deadline slots by when their sample
window ended. `expiredBySubmit` counts windows already closed when
the previous draw and deadline query returned. `expiredAfterSubmit`
counts the rest, including any final gap before the end of the run.
For instance, if a 10 Hz reader was due at sample 2, the previous draw
returned at 300 ms and the next draw started at 515 ms, sample 2 had
already expired. Samples 3 and 4 expired afterward. These figures come
from existing timestamps, so older traces support the same analysis.
They cannot isolate browser scheduling, compositor load or hardware
presentation latency.

Two 30-second local Chromium runs of North Mole starting at sample
287 illustrate why both counts matter. With other builds active the
first recorded 230 slots expired by submission end and 322 afterward.
It missed 34 of 361 poses. A second run recorded zero and 144,
respectively. It submitted all 361 poses with 38 delayed. The Python
pose scan independently classified each expired slot in the second
trace and matched the JavaScript totals. Both runs matched 31 native
witnesses. Host load varied, so these runs cannot establish a policy
improvement.

The verifier checks offsets against elapsed times, timing order and every
reported deadline against the SDK. It compares pixels and events at the
first submission in each occupied interval and the last submission,
up to 31 samples, in fresh native processes. The interval is one second
for the short run, four seconds for two minutes and ten for five minutes. The checksums come from a separate
repaint. They cannot establish what was scanned out during the timed run
or whether a host omitted records. Use the consecutive check to exercise
every sample of a short sequence.

One offline Chromium run of the 137 × 55 North Mole view starting at
sample 287 covered 4,320 sample slots in 30 seconds. Before rounding
long timer delays up to whole milliseconds, 298 slots passed after a
scheduled wake. The next run recorded one such slot and 3,958 held
slots. Both submitted 361 draws, with zero late submissions and a
0.2 ms p95. All 31 witnesses per run matched native playback. An early
timer can push the remaining fraction of a millisecond onto an animation
callback. The shared scheduler now rounds up for waits over 25 ms.
A two-minute run with `PP_SECONDS=120 node sdk/check-offline.mjs`
covered 17,280 slots in the same view. Chromium submitted 1,441 draws
with zero late submissions, held 15,838 slots and passed one scheduled
slot. The timed loop used 1,440 timer callbacks and one animation
callback. Submission p95 was 0.2 ms. All 31 native checks matched.
These local runs do not establish device power or presentation timing.

### Early timer recovery

The offline player and timed probe request one 1 ms retry if a long
timer returns up to a millisecond before its deadline. An early retry
falls back to the usual animation callback. Continuous animation keeps
its frame schedule. The optional `wakes.retries` count is included in
`wakes.timers`. Each retry requires a preceding long timer. Older reports
omit the counter, so its absence provides no evidence about early wakes.

Run `node sdk/bench-wakes.mjs` to reproduce a controlled comparison.
It uses the actual Blood/Wasm North Mole poses, events and deadlines for
a 137 × 55 camera starting at sample 287. Callback timing is simulated.
Each policy runs 30 seconds at eight evenly spaced display offsets for
30, 60, 90, 120, 144 and 240 Hz. Drawing and querying a deadline together
cost a fixed 0.2 ms in the model. An ideal display takes the most recent
completed submission at each refresh without queueing.

With each long timer forced 0.8 ms early, the eight 60 Hz runs together
produced these counts. The last row forces a 4 ms minimum retry delay.

| Policy | Delayed poses | Stale display slots | Callbacks | Retries |
| --- | ---: | ---: | ---: | ---: |
| Wait for animation callback | 1,440 | 2,880 | 5,771 | 0 |
| Retry once | 4 | 312 | 5,195 | 2,304 |
| Retry once with a 4 ms minimum | 4 | 599 | 5,195 | 2,304 |

No complete pose was skipped. At 90 Hz, callback count increased from
5,051 to 5,197 under the same early timer stress. The simulated on-time
and 8 ms late timer cases were identical across policies at every rate.
This change addresses early wakes only. Neither display timing nor
power consumption on a device can be inferred from these counts.

A separate 30-second offline Chromium measurement of that view recorded
360 timers, one animation callback and zero retries. All 361 visual runs
had a submission. One was delayed by one sample. The 31 native witnesses
matched, and the Python scan agreed on all 3,958 held slots. This run
did not exercise the retry, so it provides no estimate of real-world
speedup.

### Recovering a held pose after a late callback

The offline player and the timed probe schedule from the original sample
clock. Suppose a pose starts every 80 ms. A timer due at 80 ms returns
at 143 ms, leaving 17 ms before the next change. Waiting for the next
animation callback can be too early, and waiting for another can skip
the start of the next pose.

After drawing, the reader checks the distance between the last requested
deadline and the new one. If it exceeds 25 ms and at least two sample
steps remain from the selected sample, the reader can schedule the
remaining wait of more than 1 ms through 25 ms with one rounded-up timer.
It checks elapsed time again on wake. The 1 ms early retry remains
reserved for long timers. Continuous one-step playback stays on its
existing path. Pausing, editing or hiding the reader cancels a pending
recovery. The reader never queues draws for elapsed samples.

The stall case in `node sdk/bench-wakes.mjs` adds 65 ms to every fifth
long timer. All other inputs match the callback model above, with a
4 ms minimum short timer. The control replaces only the recovery wait
with an animation callback. Across eight 30-second offsets per rate,
neither policy missed a complete pose.

| Simulated refresh | Delayed poses, frame → timer | Stale display slots, frame → timer | Callbacks, frame → timer |
| --- | ---: | ---: | ---: |
| 30 Hz | 900 → 487 | 1,380 → 920 | 3,188 → 2,893 |
| 60 Hz | 720 → 484 | 2,580 → 2,184 | 3,368 → 2,896 |
| 90 Hz | 660 → 483 | 3,360 → 3,004 | 3,668 → 2,900 |
| 120 Hz | 600 → 482 | 4,320 → 3,874 | 3,908 → 2,905 |
| 144 Hz | 480 → 480 | 5,160 → 4,788 | 4,088 → 2,909 |
| 240 Hz | 480 → 480 | 8,460 → 8,117 | 4,868 → 2,922 |

For the browser comparison, build the native reader and run
`node sdk/bench-recovery.mjs`, then repeat with `--reverse`. Each command
runs four 30-second offline Chromium measurements, two without injected
load and two with 65 ms of synchronous main-thread work before every
fifth long timer callback. The frame control substitutes a real animation
callback for each requested recovery timer. The total callback count
includes both kinds. The injected workload is deliberately artificial.
The native reader checks witnesses and the Python decoder independently
scans all 4,320 samples per run.

Local Chromium results below show the frame control first in each
pair of numbers. The reverse run executed the timer policy first.
All eight runs passed 31 native witness checks each and agreed with
the Python pose scans.

| Order | Injected stall | Stalls | Callbacks | Poses missed | Poses delayed | Stale samples |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Forward | None | 0 / 0 | 361 / 361 | 0 / 0 | 4 / 8 | 17 / 29 |
| Forward | 65 ms | 59 / 60 | 397 / 363 | 30 / 0 | 89 / 62 | 834 / 546 |
| Reverse | None | 0 / 0 | 368 / 361 | 4 / 0 | 60 / 5 | 285 / 7 |
| Reverse | 65 ms | 50 / 49 | 401 / 310 | 41 / 61 | 192 / 148 | 1,511 / 1,543 |

The browser runs disagree about missed poses under load. In the
reverse stalled pair, 1,505 / 1,543 slots expired after submission,
and 6 / 0 by submission end. Each policy influenced the number of
long timers, and the host was shared. Neither the load nor the
injected work was identical. Fewer callbacks in this benchmark do
not establish improved presentation or energy use. The control and recovery runs therefore need a shared workload.

### Replaying the same blocked intervals

The `fixed` rows in `node sdk/bench-wakes.mjs` use a common clock for
both policies. Callbacks are unavailable during 72 windows starting
at 79 ms and recurring every 413 ms, irrespective of how many callbacks
the reader requests. When a wake lands inside a window it waits until
the window ends. This models callback availability, with a constant
0.2 ms submission cost. It does not simulate preemption during a draw.

Totals below cover 48 runs per policy and window duration, eight display
offsets at each of the six refresh rates. Frame control precedes timer
recovery. Only the ideal display model supplies the stale slot counts.

| Window | Complete poses missed | Delayed poses | Stale display slots | Callbacks |
| --- | ---: | ---: | ---: | ---: |
| 35 ms | 0 / 0 | 1,312 / 1,312 | 4,545 / 4,545 | 17,366 / 17,366 |
| 65 ms | 0 / 0 | 2,544 / 2,464 | 11,980 / 11,776 | 17,959 / 17,366 |
| 110 ms | 1,200 / 1,200 | 3,520 / 3,280 | 29,409 / 28,809 | 17,580 / 16,267 |

At 65 and 110 ms the recovery reduced callback counts and stale
display slots at every tested refresh rate. It recovered no complete
poses lost to the blocked intervals. A host that needs to draw while
its main thread is blocked needs a separate execution context.

### Count skipped poses in a timed report

Run either verifier on a trusted timed report from a CPU edition.

```sh
node sdk/verify-probe.mjs --scan-poses painting.pp timed.json
python3 -B sdk/independent/playback.py painting.pp timed.json --scan-poses
```

The scan renders every sample, including gaps after a deadline and the
tail after the last submission. Large views and long runs can take much
longer to check than to play. The comparison uses all RGBA bytes at the
requested output size. A change to a clock or an event alone does not
start a new visual pose.

| Field | Meaning |
| --- | --- |
| `runs` | Contiguous intervals of identical pixels, including the initial pose |
| `missed` | Intervals containing no submitted sample |
| `delayed` | Intervals first submitted after their starting sample |
| `maxDelaySamples` | Longest delay for a pose eventually submitted during its interval |
| `staleSamples` | Slots where expected pixels differ from the most recent submission |
| `staleEventSamples` | Slots where expected event membership differs from that submission |

If A returns after B while the host keeps showing A, the second A can
lack a submission while its pixels are already correct. Use stale samples
to distinguish this case. A submission counts at its selected sample.
This reconstruction omits draw duration, compositor queues and physical
scanout. Any pixel or event change before a promised wake fails the scan.
SP01 has only sparse GPU witnesses and cannot support this comparison.

A local 30-second offline Chromium run of North Mole at 137 × 55 from
sample 287 produced 361 visual runs in 4,320 samples. The browser
submitted at least once within every run. Three runs started late by up
to six sample slots (41.7 ms at 144 Hz). Eight slots had stale pixels
and one had stale event membership. Both verifiers agreed, including
3,951 promised holds. All 31 native witnesses matched. This single run
does not explain earlier runs that retained only aggregate counts.

### Timed report encoding

The offline reader writes version 4 for dense traces and retains version 3
JSON rows when there are fewer draws than one per 32 sample slots.
Both verifiers retain the 8 MiB file limit. Version 4 keeps the version 3
header fields and replaces `rows` with three fields.

* `trace` is standard padded Base64. The first `samples` decoded bytes
  each describe one slot. Bit 0 marks a draw. Bit 1 marks a deadline
  set by the previous draw. Other bits are zero. Process a deadline
  before a draw in the same slot. Slot zero contains only a draw.
  A wake may precede the following draw if the host was late. Each
  subsequent draw requires exactly one preceding or coincident wake
  since the last draw. A final wake can occur without a draw. A final
  draw with no wake has a null next offset.
* After the flags, each draw contributes two little-endian binary64
  values in draw order, elapsed milliseconds and submission milliseconds.
  `crc32` covers the decoded flags and timing bytes together. Keeping
  offsets separate from elapsed times lets a verifier catch incorrect
  sample selection.
* `witnesses` contains up to 31 captured results in draw order, each
  with its sample offset, event list and RGBA checksum or spatial grid.

Run `node sdk/check-report.mjs` with the native reader built. A synthetic
clock drives an alternating one-pixel Blood program through 300,000 draws
in a five-minute sample window at 1,000 Hz. The version 3 file occupied
18,567,989 bytes and version 4 occupied 6,801,895 bytes. Every row matched
after decoding. Native and standalone Python verification covered 31
witnesses each. The simulated clock tests capacity and precision.
It provides no measurement of attainable frame rate.

## Application interface

In the generated directory the host helper handles asset loading.

```js
import {load} from './host.mjs'
const scene = await load('./mail.pp')
const renderer = await scene.createRenderer({canvas})
canvas.width = 344
canvas.height = 144
renderer.draw({sample: 1920n, viewport: {x: 12460, y: 16600, width: 3440, height: 1440}})
```

[Save a view and named phase holds](media/PR01.md) to resume on a disconnected browser or native host.

For worker or Node use, supply the media and trusted Wasm bytes directly. No DOM, system clock or network is required for layered playback.

```js
import {Phasepaint} from './core.mjs'
const scene = await Phasepaint.open(bytes, {life: wasmBytes, limits: {maxPixels: 1024}})
const renderer = await scene.createRenderer()
const request = {sample: 288n, phases: {turn: [2, 5]}, outputWidth: 32, outputHeight: 32}
const pixels = new Uint8Array(32 * 32 * 4)
renderer.draw(request, pixels)
console.log(renderer.events(request), renderer.nextChange(request))
renderer.close()
scene.close()
```

- Scene metadata is immutable. A scene can create independent renderers. Each GPU renderer requires a dedicated canvas. Release renderers before closing the scene. The host owns the canvas, scheduling and input smoothing.
- A sample is an unsigned 64-bit integer at `scene.info.hz`. Use BigInt beyond the safe integer range. Named ratios override individual clocks. Unspecified clocks retain their sample-derived values. Layered requests can supply a palette in validated program order. Host inputs must be resubmitted after changes.
- A viewport is an integer rectangle in the authored world. Sample output pixel centres with floor rounding. The default is the full rectangle. Output is bounded to 3,440 × 1,440 and any tighter caller limit. For a canvas the backing dimensions determine the output.
- Layered RGBA8 results without a destination may be overwritten by the next draw. Supply caller-owned memory or copy before retaining. A borrowed buffer cannot be passed back as a destination. GPU results stay on the canvas.
- JS `nextChange(request)` returns the earliest possible **absolute sample** or null. Pass false as the second argument for visible motion alone. C reports a relative delta with zero for no further deadline. Changing inputs, camera or edition invalidates a deadline. The layered renderer accounts for spans in every pose. The [PN01 reader](panorama/#viewport-deadlines) includes reflected dependencies. Indexed and trusted shader profiles conservatively assume the next sample may differ.
- [Media discovery](media/) uses bytes, including older files with identical extensions. The [LFB1 specification](media/LFB1.md) defines exact layer semantics. The [C SDK](native/#opening-distributed-files) opens raw, gzip and PP01 editions of QFP1, QFP2, LFB1, LFD1 and [PN01](native/#spatial-playback). The [GLES3 adapter](spatial/) is a separate native API. The browser supports indexed QFP, with cropped CPU fallback for sprite packs, and named WebGL2 extensions. The extension descriptor requires the matching trusted renderer and shader. It cannot supply code.

## Evidence and limits

In the staged build, North Mole's initial page, JS modules, Blood Wasm and base total 44,271 uncompressed file bytes. The core Wasm is 13,462 bytes. Concatenating the three core JS modules and using gzip -9 yielded 7,436 bytes. Including the element, host and WebGL module yielded 15,173 bytes of compressed JS. These are build sizes. Actual per-request transfer and device energy require the [ultrawide study](../ULTRAWIDE.md).

North Mole's validated layer bounds are 259 spans and 14,615 source pixel writes per draw, including the clear. For the local River Hours LFD1 the bounds were 31,094 and 126,630. The same API rendered that 320 × 180 file and recovered the first frame after a seek. `limits.maxSpans` and `maxSourceWrites` constrain layered drawing after validation. The figures exclude indexing, output resampling, memory copies and ancillary work. Indexed CPU playback reports its own bounds and PN01 estimates work for each [requested view](#checking-a-portable-view-before-drawing). This kit has no general guarantee for untrusted input or zero allocation.

```sh
node sdk/core.test.mjs
node sdk/media/media.test.mjs
node sdk/media/lfb1.test.mjs
sdk/native/check.sh
sdk/spatial/build.sh
python3 sdk/spatial/check.py
node sdk/conformance.mjs
```

The last check needs Playwright, Chromium and the two native builds. It interrupts an optional upgrade, retries, restores WebGL offline and compares browser frames against fresh processes. North Mole matched exactly for five requests including the largest sample and event names. On Chromium SwiftShader and Mesa llvmpipe the three train views and one field view had mean absolute RGB differences of 0.025–0.032 levels and a maximum of one level. These tolerances describe the selected fixtures and drivers. Native and browser hosts share source. Independent decoding, broader GPU qualification, mobile energy and a stable release remain open.

## More ways to embed a painting

- Open `fjord.html` in the generated site for [The Bells of Hestvik](panorama/), a declarative, navigable landscape with an offscreen reflection dependency.
- [The Last Crossing](study/) composes a timed camera and dusk controls with the trusted Night Mail renderer.
- [The Cobalt Hour](tiles/) uses a tiled 4K surface driven by the existing layered player.
- [An independent Python decoder](independent/) reads PP01, LFB1, LFD1, [QFP1 and QFP2](media/QFP.md) and [PN01](panorama/). It exchanges [saved requests](independent/#portable-conformance-corpus) with both SDKs. Run `node sdk/cross-reader.mjs` to check Blood output and event membership over 384 requests.

For layered content, `renderer.damage(previousSample, nextSample)` returns a conservative rectangle in source pixels or null if no pixel can change. It includes both disappearing and appearing spans. Use it only between default-clock draws on the same retained surface. After changing phases, palette, destination or viewport, redraw the whole view. It excludes event changes.

## Admission and deadline checks

Layered `scene.info.cost` reports [four work bounds](media/LFB1.md#deriving-work-limits-from-validated-bytes).
Each can also be supplied as an inclusive ceiling in `limits` when opening
media. The [native API](native/#bound-work-before-creating-a-renderer)
offers the same policy. The SDK rejects layered wake limits on other
profiles. Separate byte, output and profile limits still apply.

Native and Wasm use Blood's `program_bounds` after the program index
validates and expands the input. Each layer supplies its maximum span
and write counts, total run words and the union of all painted extents.
The two maxima may occur in different poses. The browser also retains
a half-open rectangle per moving pose for damage tracking, including
an inverted rectangle for empty poses. The largest layer needs 8,197
scratch words during opening. These fit in the existing trace allocation.
Only detached rectangles and the small event prelude leave Wasm. Other
views reuse the scene summary. Hosts with an older module retain the
JavaScript inspection path. See the [opening measurements](PROGRESSIVE.md#blood-layer-inspection).

Run `sh sdk/native/check.sh` to build both native probes and compare
26,496 deadlines from three fixtures. JavaScript and native queries must
agree at every tested sample, including event-aware and visual-only
requests. The independent Python decoder computes each frame and event
membership regardless of deadlines. Its program tables provide a separate
count of the four bounds. Run `node sdk/check-deadlines.mjs --inject` to
force a missed event. This must fail at North Mole sample 288.

## Sleep through an unchanged view

For layered scenes, call `nextChange(request,false)` after drawing. A null
answer lets the host sleep until an input changes. Include events by
omitting the second argument. Recompute after changing the camera, output
size, external phases, ground, ink or visibility. A hidden clock can still
carry an event. The web element keeps time even when its current edition
has no visual deadline. Loading a more detailed edition uses elapsed
visible playing time, excluding pauses.

The shared Blood routine compares adjacent poses in the destination
sampling grid. For source width S, output width D and a clipped edge e
relative to the viewport, the first affected column is
floor((2eD + S − 1) / (2S)). Apply the same rule vertically. Skip empty
intervals. Consume matching prefixes in order, even when adjacent ink
is split into different runs. Source rows that expand to several
destination rows need only one comparison. No pixel buffer is allocated.

The native query walks toward the nearest edge on each clock. At worst
it examines each moving run twice, using constant additional space.
JavaScript caches sorted edge positions per output grid, with at most
one visual edge per pose and two event edges per event before deduplication.
It binary searches the cached arrays. Earlier Wasm builds without the
comparison export conservatively wake at pose edges. The module including
batch visibility queries, layer admission, destination projection and patch comparison occupies 31,659 bytes with full link-time optimization and Binaryen 133. Occlusion by another layer, equal colours and
skipped intermediate poses may still cause early wakeups.

### Conformance

The North Mole joint cycle spans 2,880 samples. The counts include the
initial frame and omit event-only wakes. Both native encodings and the
browser binding check held pixels against unconditional draws.

| View | Scheduled draws | First visual change |
| --- | ---: | ---: |
| 6 × 5 at (57, 26) | 1 | None |
| 1 × 1 at (24, 30) | 31 | 48 |
| Whole source to 1 × 1 | 1 | None |
| Whole source to 8 × 4 | 75 | 72 |
| Whole source to 32 × 16 | 210 | 12 |

The 1 × 1 whole-source view still wakes for the event at 288 when
requested. The schedule counts describe rendering opportunities, with
no implication for device energy. Run the tests from the project root.

~~~sh
node --test sdk/core.test.mjs sdk/wake.test.mjs
sh sdk/native/check.sh
node sdk/conformance.mjs
~~~

The synthetic coverage check compares 37 poses at 144 different output
grids to full draws. Separate fixtures exercise 4,096 poses, reverse
steps, skipped slots, stopped clocks and the unsigned 64-bit time limit.
The browser test replaces an indefinitely sleeping base after two seconds
playing, nine paused and three more playing. At 60 Hz the new edition
must start at sample 300.

## Indexed files without a window

Supply the trusted pack.wasm module from the SDK build as the indexed
option. This selects the portable Blood compositor in Node, a worker or
a browser. It accepts both QFP representations, arbitrary crops, caller
storage and [saved requests](media/PR01.md). No canvas is required.

```js
import {openEdition} from './request.mjs'
const scene = await openEdition(paintingBytes, {indexed: packWasmBytes, limits: {maxPixels: 430 * 180}})
const renderer = await scene.createRenderer()
const saved = scene.save({sample: 1000000000n, outputWidth: 430, outputHeight: 180})
const target = new Uint8Array(430 * 180 * 4)
renderer.draw(scene.restore(saved), target)
renderer.close()
scene.close()
```

The [native profile limits](native/#indexed-playback) describe the shared
draw budget. With a maximum output area of 1 through 131,072 pixels,
compact renderers share the scene's validated Wasm instance. Each
reserves 12 bytes per maximum pixel and 1,024 bytes of clock scratch.
Closing a view returns its slot to the scene for reuse. Capacity follows
the peak simultaneous view count. Larger limits select independent full
instances unless the host sets a separate grid budget. Both paths stage QFP2 blocks through at most 64 KiB of the
future index. Compact scenes also drop the host payload after opening.
Full scenes keep it to construct independent instances. This still needs
the entire wire file on the host before decoding. The indexed Wasm
binding streams gzip output into Blood memory. QFP1 takes one pass and
QFP2 takes a directory pass followed by expansion unless its optional
[size hint](media/QFP.md#optional-gzip-allocation-hint) is present.
Full views reuse the directory and replay the private compressed bytes.
Compact views share the expanded program.

Inspect scene.info.memory for compact mode, programBytes, inflatePasses
for a successful open (excluding a discarded hint), surfaceBytes per view, slots
and linearBytes. The last two report the shared arena for compact scenes
or the first instance for full scenes. Linear memory excludes JS objects,
host buffers and the display. See [measurements](native/#compact-indexed-views).

Media discovery reads the LF01 rate for QFP1 and QFP2. Files without
that extension use 12 Hz. Small CPU views use [direct sampling and
viewport deadlines](native/#indexed-playback). The separate
browser WebGL backend retains its existing device and canvas requirements.
Rebuild pack.wasm from source with `bash web/build.sh`, then run the
SDK build. The layered life.wasm module remains separate.

### Magnified indexed playback

For a small QFP region on a large screen, supply both limits at open.
The portable CPU reader checks them during draw, wake queries, preflight
and playback fitting. The web host selects CPU playback for this option.
The lower-level API rejects a simultaneous GPU scanout request.

```js
const scene = await openEdition(bytes, {indexed, limits: {
  maxPixels: 3440 * 1440, maxGridPixels: 137 * 55
}})
const view = await scene.createRenderer()
const q = {sample: 617n, viewport: {x: 697, y: 303, width: 137, height: 55},
  outputWidth: 3440, outputHeight: 1440}
const target = new Uint8Array(scene.preflightPlayback(q).outputBytes)
view.draw(q, target)
view.close()
scene.close()
```

The grid takes the smaller of source and output extents on each axis
before multiplying. This also covers a wide crop reduced horizontally
and enlarged vertically. Set `maxGridPixels` between 1 and 131,072.
When either limit would be exceeded, `fitPlayback` can choose a smaller
output while keeping the camera. The saved PR01 remains independent of
the host's budgets. See [native playback](native/#magnified-indexed-playback).

### Fit a transferred camera before committing

After `viewready`, ask a portable element to fit a proposed request or
a matching PR01 Uint8Array without changing playback. The element uses
the scene's output and grid limits, any gallery reservation and the
per-call work ceilings. Preview the resulting dimensions before calling
`setView`. A direct `restoreView` continues to require the exact saved grid.

```js
const {request, work} = painting.fitPlayback(incomingRecord, {outputBytes: 800000})
await painting.setView(request)
const acceptedRecord = painting.saveView()
```

For QFP, set `playback-limits='{"maxGridPixels":4608}'` on the element.
A native host uses [the same two budgets](native/#magnified-indexed-playback)
with `--fit --grid-pixels 4608 --output-bytes 800000`. The output ceiling
counts packed bytes. Grid cells count sampled source positions.

Run `node sdk/check-grid-fit.mjs` after building the native reader.
Chromium receives a native record at the last unsigned 64-bit sample,
fits it offline, returns its own record for native rendering, seeks away
and restores the independently fitted native result. Seven cases compare
PR01 bytes and RGBA hashes, including two mixed-axis crops, a one-pixel
output and a layered camera with a held clock. The Linux package suite
also checks QFP1 and QFP2 fitting under emulated ARM64.

A hard grid ceiling can cause a large jump. With 4,608 cells a 96 × 48
crop can fill 3440 × 1440. A 97 × 48 crop exceeds the cap until one axis
falls below the crop size. The first passing proportional grid is 108 × 45.
This preserves the entire crop but loses detail. Allow 4,656 cells to
retain full magnification for both cameras.

### Bounded indexed strips

A host can spend more work to keep the same output under a fixed scratch
limit. For QFP CPU playback set the element's
`playback-limits='{"maxGridPixels":4608,"maxGridStrips":2}'` or pass
those two fields in `openEdition`'s `limits`. The 97 × 48 crop above now
fills 3440 × 1440. Blood samples 47 rows and then one row using the
original camera throughout. Displaced reads can reach outside the strip.
Overlapping sprites keep their original order. PR01 carries the view.
Each receiving host chooses its own limits.

The default is one pass. Allow 1–64. Take the smaller of source crop
and output on each axis to get the sampled columns and rows. One full
sampled row must fit. Each pass covers floor(cells / columns) rows.
With multiple passes enabled, `scene.preflightPlayback(q).gridStrips`
reports the required count. The span budget covers the scene's single
pass bound times the configured maximum because each pass can revisit
displacement spans. Output storage, scene data and fixed overhead are
separate. Explicit patches compare final colours in 8 × 8 cells.
Adaptive presentation submits a full frame for multi-pass draws.

Run `node sdk/bench-grid-strips.mjs` for the long-form lighthouse.
One Node 24 run alternated draw order, warmed six times and measured
30 draws per case into caller-owned buffers. RGBA and next-change
queries matched at all 36 samples per pair.

| Crop → output | Passes | Grid bytes | Median draw ms | p95 ms |
|---|---:|---:|---:|---:|
| 97 × 48 → 3440 × 1440 | 1 | 55,872 | 0.476 | 0.702 |
| Same | 2 | 55,296 | 0.487 | 0.683 |
| 1720 × 720 → 501 × 213 | 1 | 1,280,556 | 0.977 | 1.293 |
| Same | 24 | 55,296 | 2.227 | 3.195 |

The overview saves about 96% of grid storage at over twice the draw
time here. The magnified view still needs 19,814,400 output bytes.
These timings exclude presentation, energy and device-specific costs.

### Skipping displacement groups

Blood stores up to 128 inclusive row ranges in 1,024 extra bytes per
SDK index. Each group covers consecutive displacement commands in file
order. Draws test the first and last sampled source rows of each strip.
Wake queries use the full camera. The ranges describe destinations.
A retained command can still read from any validated source position.
Scattered commands can defeat pruning, so the portable span limit
still covers an exhaustive scan. The legacy device layout stays unchanged.

Reproduce the comparison with the previous direct scanner from the
repository root.

```sh
git show 738b433:web/runtime-fast.wasm > /tmp/phasepaint-direct.wasm
node sdk/bench-grid-ranges.mjs /tmp/phasepaint-direct.wasm
```

On the 8,299-run demo, Node 24 alternated order for ten warmup and
100 timed requests per route. All 330 RGBA results and next-change
samples agreed. Median draw times exclude presentation and startup.

| Output | Passes | Direct ms | Indexed ms |
|---|---:|---:|---:|
| 501 × 213 overview | 1 | 1.063 | 0.848 |
| 501 × 213 overview | 24 | 1.828 | 1.219 |
| 128 × 64 moving crop | 64 | 0.996 | 0.143 |

The moving crop deliberately spends only one sampled row per pass.
Its median wake query went from 0.009 to 0.001 ms. The overview with
24 passes measured 0.006 ms in both builds. These local timings do
not establish a mobile battery or display frame rate result.

### Retaining indexed output

For repeated views, pass `patches: 'view'` and an explicit
`limits.maxPixels` to the indexed CPU reader. Call `renderer.patch(q)`
instead of `draw(q)`. The result includes a borrowed, read-only `rgba`
array and a row-major `blocks` mask of clipped 8 × 8 destination cells.
Each bit of damage follows the final pixel colours after displacement,
occlusion and sprites. First presentation, resize, a direct draw or
`invalidate()` resets history. Call `invalidate()` after external changes
to the destination. A failed canvas upload invalidates automatically.
A portable element with `updates="auto"` and a saved view or explicit
output cap can use this path. GPU scanout stays separate.

Blood resolves the sampled grid. The browser keeps one expanded result in
host memory and compares one representative per footprint for unchanged
grid shapes with at least fourfold area expansion. For dense changes the
host finishes with a contiguous transfer after 1/16 of the grid changes.
A grid shape change at the same output dimensions compares all destination
pixels. Native hosts can use [the same retained layout](native/#magnified-indexed-playback).
A host that knows the camera is moving continuously can prefer direct draws.

### Adaptive indexed presentation

For the indexed CPU path, `renderer.updateIndexed(q)` uses the same
opening options and ownership rules as `patch(q)`. The result always
contains a complete `rgba` view. When `blocks === null`, present the full
image. Otherwise the mask describes exact changes. With a canvas the
SDK presents it for you. The portable element selects this path with
`updates="auto"` and either a saved view or an explicit output cap.
On first use, after a reset, or on a grid or destination resize, it
draws the complete image. A direct draw invalidates history. Switching
back from an exact patch seeds the adaptive estimate again.

[Blood](blood/indexed.blood) samples a 16 × 16 lattice of final colours,
using 1,024 bytes per active adaptive view for previous samples. It picks
a full transfer when 64 samples change, or when 32 change and either the
camera moved or the changes form at least 24 horizontal runs. These are
tuning choices. A miss always takes the exact comparison path. A test
changes one pixel between all probe positions and checks its enlarged
footprint. The next quiet frame can resume sparse presentation immediately.
Older Wasm readers without the hint continue with exact comparisons.

Run `node sdk/native/bench-retained.mjs` to compare destination updates
and verify all pixels after each seek. The 81 × 39 crops start at
(697, 303) and fill a 3440 × 1440 target. The benchmark rotates three
renderers, discards six warmups and reports the lower median of 30 draws.
It excludes presentation and verification. [Native reproduction](native/#adaptive-indexed-output)
uses the same requests. Chromium conformance separately interrupts an
upload, resizes the canvas, reads back 80 changing views per profile,
checks 80 repeats each and compares an offline pan with native playback.

Local lighthouse results in milliseconds per draw on x86-64 follow.
Running advances 13 samples per frame. Panning also shifts one source
pixel each frame. Both hosts chose full transfers for the same number
of measured frames and resumed exact comparisons immediately on stop.

| Host and path | Direct | Exact retained | Adaptive | Adaptive full transfers |
| --- | ---: | ---: | ---: | ---: |
| Native held | 0.322 | 0.038 | 0.038 | 0/30 |
| Native running | 0.319 | 0.083 | 0.082 | 7/30 |
| Native pan | 0.322 | 0.364 | 0.339 | 30/30 |
| Node/Wasm held | 0.428 | 0.075 | 0.071 | 0/30 |
| Node/Wasm running | 0.438 | 0.205 | 0.194 | 7/30 |
| Node/Wasm pan | 0.452 | 0.856 | 0.490 | 30/30 |

Direct drawing remained fastest during continuous panning. A different
crop can have different damage. These measurements do not establish
a display rate or energy benefit.

## Destination-sized layered drawing

For ordinary LFB1 and LFD1 views, Blood now projects the selected
spans into a grid of `min(crop width, output width)` by
`min(crop height, output height)`. It walks destination rows in order,
locates the source row containing each pixel centre and advances a
cursor past skipped spans. Each span in the selected row is clipped
and converted to a half-open interval using the same edge rounding
as wake queries. The painter's order is unchanged. The grid never
expands either source dimension. If the host magnifies an axis, it
replicates samples on that axis during final transfer. This preserves
the existing draw budget for mixed downsampling and magnification.

An editable ground stays private to its view and costs four bytes per
source pixel. Blood samples the edited background at the same centres
as the spans and skips layers attached to hidden clocks. Only the
destination grid needs drawing scratch. Source-sized patches still need a
full source surface, since edits can expose previously covered pixels. The [native API](native/#compact-layered-views)
can reserve a small surface explicitly. For Wasm use, for example,
`open(input,{life,limits:{maxPixels:137*55}})`. Inspect
`scene.info.memory.projected` for availability, `capacityPixels` for the
source or capped output area and `scratchBytes` for the actual shared
workspace. Scratch also accommodates the 64 KiB trace block and, for
an ungrounded static foundation, one byte per source cell. Older Wasm modules
fall back to full-frame rendering.

Run `node sdk/bench-layer-projection.mjs` to compare projection with the
same Wasm module using the previous full-frame transfer. The benchmark
alternates order, discards three warmup blocks, takes the median of nine
blocks and checks the final frame of every block byte for byte. Local
Node 24 measurements at 137 × 55 follow. They include transfer into
caller-owned memory and exclude presentation.

| Scene | Full source µs | Projected µs | Full / projected linear bytes |
| --- | ---: | ---: | ---: |
| Two moving span layers | 99 | 5 | 6,553,600 / 5,636,096 |
| Checkerboard, 115,200 runs | 374 | 181 | 3,080,192 / 2,359,296 |
| Last Ferry | 64 | 35 | 1,310,720 / 1,310,720 |

The initial algorithm projected both axes of every run. On the
checkerboard it took roughly three times the full draw time at this
size. Skipping unsampled rows before projecting horizontal edges
reversed that result. Cost still depends on span density. Magnifying
both axes of the entire painting uses the same full-source path in
both benchmark configurations.

With `PP_GROUND=1 node sdk/bench-layer-projection.mjs`, the control
disables the new ground projection export and draws over the same
opaque background at full size. At 137 × 55, median times in µs went
from 81 to 25 for moving spans, 349 to 199 for the checkerboard and
60 to 54 for Last Ferry. The first two saved 851,968 bytes each in
Wasm linear memory. Last Ferry stayed at 1,376,256 bytes. A repeat at
320 × 180 and 639 × 359 showed the checkerboard about 8% slower with
projection. The compact path enforces the requested scratch cap even
when a full frame would be faster.

## Adaptive source updates

For a layered painting shown at its authored resolution, enable retained
composition with one attribute.

```html
<phase-paint src="harbour.pp" updates="auto" autoplay></phase-paint>
```

The default is `updates="full"`. Automatic updates keep one private
source surface per renderer for LFB1 and LFD1. With a saved `view-src`
the element uses [adaptive magnification](#adaptive-magnification).
Other profiles keep their own renderers. In a custom host use `open(bytes,{life,patches:true})`,
create a source-sized canvas renderer and call `view.patch({sample})`.
The same method works headlessly. Source patches require the source
area to fit the output budget. Call `invalidate()` after losing canvas
contents. The element does this on the 2D context restoration event.

On a seek, Blood erases the previous strokes that disappeared, marks
the old and new extents, and includes edited ground pixels. The mask
conservatively covers affected 8 × 8 cells. When damage is sparse and
the stack is expensive, the compositor groups adjacent cells into
horizontal strips. For each row and visible layer it binary-searches
the sorted spans for the first one ending beyond the left edge, then
replays strokes clipped to both edges in painter's order. Adjacent
unmarked pixels remain untouched. Holds can return an empty mask.

The current heuristic uses the ordinary sequential replay below 16,384
source pixels, above one eighth of blocks marked, or when visible
spans number less than eight per affected block per visible layer.
The host also switches to a bulk pixel copy above one eighth of blocks.
It combines canvas uploads as described under destination patches.
The extra work includes a block scan, layer counts and at most eight
binary searches per marked block per visible layer, with bounded row
and span indices. This is separate from the source write budget.

Run `node sdk/bench-strips.mjs` to alternate ordinary projection,
exact destination comparison and source patches against synthetic
layers. An optional preceding Wasm path adds a fourth arm using the
same current binding. The harness checks the last frame in each block
against the ordinary draw. Local Node 24 median microseconds with
the preceding Wasm from 91ffa69 follow.

| Scene | Ordinary | Destination | Source | Previous source |
| --- | ---: | ---: | ---: | ---: |
| Highlight on a checkerboard | 348 | 633 | 17 | 298 |
| 32 moving bands | 350 | 642 | 91 | 308 |
| 32 bands on a simple plate | 75 | 373 | 37 | 35 |
| Scattered motion | 72 | 399 | 48 | 47 |

`node sdk/bench-layer-canvas.mjs` runs the static element in headless
Chromium, alternating full, auto, auto and full for each scene. After
12 warmup submissions it measures 180 frames per run and checks the
last canvas against a fresh full render. Set `PP_FRAMES` for longer
runs. Local results per run were consistent across both orders.

| Scene | Mode | Canvas calls | Pixels submitted | Median submit ms |
| --- | --- | ---: | ---: | ---: |
| Highlight, 637 × 357 | full | 180 | 40,933,620 | 0.4 |
| Highlight, 637 × 357 | auto | 360 | 31,980 | 0.1 |
| Scattered, 640 × 360 | full | 180 | 41,472,000 | 0.1 |
| Scattered, 640 × 360 | auto | 180 | 41,472,000 | 0.1 |

Each run reached 60 submissions per second. Submit times include the
canvas API and exclude scheduling and physical presentation. These
short synthetic runs do not establish device power or GPU traffic.

## Destination patches

For LFB1 and LFD1, request a private output history with an explicit
pixel cap. Choose the largest output this view will use. A 320 × 180
display needs a cap of 57,600 even if the source is much larger.

```js
const scene = await open(input, {life, patches: 'view', limits: {maxPixels: 320 * 180}})
const view = await scene.createRenderer({canvas})
const q = {sample: 101n, viewport: {x: 4, y: 3, width: 80, height: 41}}
const {blocks, columns, rows, rgba} = view.patch(q)
```

With a canvas, set its backing dimensions before patching. Without a
canvas, specify `outputWidth` and `outputHeight` or use the crop size.
The first patch, a resize, `draw()` or `invalidate()` forces all blocks
on the next patch. Invalidate after external canvas writes, same-size
canvas resets and context restoration. Failed canvas submissions also
invalidate history. Treat the returned RGBA as borrowed read-only
storage until the next render. The block mask is an independent copy.

After initialisation each cell is 1 exactly when a pixel in the clipped
8 × 8 destination block changed. The canvas host joins horizontal runs and
merges identical runs on consecutive rows. Above 32 merged rectangles it submits the full frame.
The planner stores at most 32 rectangles in 256 bytes before writing to Canvas.
No change means no submission. Use `nextChange()` to avoid evaluating
a view that cannot change. The comparison still evaluates the selected
grid. Arbitrary previous layouts require scanning the output. It can cost more CPU than an ordinary draw.

For layered views, `scene.info.memory.historyBytes` bounds the additional
Wasm data for previous pixels, the maximum mask across legal output shapes
and the optional source mask described below. Masks are reserved at open.
Pixel storage grows in 64 KiB Wasm pages as larger views arrive and stays
available until [trim](#releasing-layered-history) or close. `scene.info.memory.linearBytes`
tracks the first instance, including its initial memory and page rounding.
Additional layered renderers with patches enabled have their own arenas.
The host also keeps four bytes per current output pixel and returns
one word per block. The source-sized `patches:true` and `'batch'`
paths remain available for incremental source composition. See
[the native equivalent](native/#compact-layered-views) for caller-owned
history. Both paths use the same Blood comparison.

In `node sdk/conformance.mjs`, local Chromium presented 80 North Mole
views at 113 × 37 then 79 × 55. Two full uploads and 194 partial ones
covered 37,390 of 341,040 possible pixels. Repeating each view once
added no uploads. This counts requested canvas area. It says nothing
about the driver's internal copies, presentation time or energy.

`PP_DELTA=1 node sdk/bench-layer-projection.mjs` compares ordinary
projection and destination patches, excluding canvas work. Local
Node 24 medians at 320 × 180 in microseconds follow.

| Scene | Ordinary draw | Destination patch |
| --- | ---: | ---: |
| Two moving span layers | 24 | 110 |
| Static checkerboard | 556 | 739 |
| Last Ferry | 51 | 90 |

Last Ferry magnifies the source. The patch path performs magnification
in Blood while the ordinary path expands pixels in the JS transfer.
This difference matters when interpreting the timing. Prefer ordinary
draws for cheap dense updates unless end-to-end measurements favour
patches. For stationary content consult the visual deadline before
either operation.

## Magnification and repeated views

The direct host transfer computes the integer source column map once
and copies repeated rows. The JS module caches one 6,880-byte map of
relative columns. The native transfer reserves the same space on its
stack. Neither map contains artwork. Packed copies preserve all four
bytes of each sample. Odd destination offsets and native row padding
are supported.

For retained layered views the browser records the last output and
sample grid dimensions. Native callers can use
[`pp_patch_sequence`](native/#retained-magnification). If both shapes
match and there are at least four output pixels per grid sample on
average, Blood compares one old pixel per sample. All pixels in that
sample's rectangle previously had the same value by construction.
Blood expands a changed sample into the exact half-open rectangle
and marks every 8 × 8 block it touches. For a grid of C columns
and output width W, boundary x lies at floor((2xW + C − 1)/(2C)).
The inner loop carries the quotient and remainder forward by adding
2W per column. Halfway cases therefore agree with direct sampling.
A different crop origin or
time leaves the rectangle boundaries unchanged. A change to the grid
shape triggers a general comparison, even when output size stays fixed.
An output resize refreshes all blocks.

Run `node sdk/bench-zoom.mjs` to alternate direct draws and patches on
an 81 × 39 North Mole crop and two larger synthetic sources.
To include a baseline, supply paths to a
previous program.mjs and life.wasm as the two arguments. The harness
checks the last frames in every block byte for byte. Local Node 24
median microseconds against f4b4652, with caller-owned direct output
and a retained display copy for patches, follow.

| Input | Output | Previous direct | Direct | Previous patch | Patch |
| --- | --- | ---: | ---: | ---: | ---: |
| North Mole crop | 137 × 55 | 51 | 18 | 27 | 26 |
| North Mole crop | 639 × 359 | 1,208 | 50 | 404 | 37 |
| North Mole crop | 1,920 × 1,080 | 11,190 | 307 | 3,512 | 141 |
| North Mole crop | 3,440 × 1,440 | 25,637 | 718 | 8,413 | 376 |
| Highlight, 1,720 × 720 | 3,440 × 1,440 | 31,218 | 3,243 | 9,886 | 3,943 |
| Scattered motion, 640 × 360 | 1,280 × 720 | 5,323 | 531 | 1,811 | 1,225 |
| Scattered motion, 640 × 360 | 3,440 × 1,440 | 25,523 | 1,720 | 9,803 | 2,497 |

The smaller crop benefits most from retained magnification. On the
larger grids the direct path remains faster before presentation.
These workloads exclude five million independently authored pixels,
canvas upload, display timing, or power consumption. The browser
conformance test separately compares four full ultrawide canvas
readbacks to new native processes, including two grid shapes.

## Adaptive magnification

```html
<phase-paint src="harbour.pp" view-src="wall.pr" updates="auto" autoplay></phase-paint>
```

With a saved view, the element checks the PR01 record size, magic,
output dimensions and checksum to set the initial pixel budget.
`scene.restore()` still verifies the full record, painting identity and
clock bindings. The layered player uses destination patches. Other
profiles keep their existing drawing paths. With `stats`, adaptive
layered submissions report `updateMode` as `draw` or `patch`.

The Wasm binding reserves a source mask only for a painting of at
least 16,384 pixels that fits the view budget and has expansion
support. The mask costs four bytes per 8 × 8 source cell, rounding up
each axis. The retained source uses existing drawing scratch. A view
showing the entire source with neither axis reduced and no palette
override can reuse source damage. On sparse changes Blood compares
only samples inside affected cells and repaints their exact enlarged
footprints. Covered motion can produce no destination changes. Above
one eighth of source cells marked, the existing dense comparison runs.
Crops, new grids, palette overrides and edits can invalidate source
history. The complete comparison restores it without dropping visible
changes. [Native callers](native/#expanding-source-damage) can pass the
source patch directly.

Three consecutive whole-canvas uploads in a saved layered view switch
the element to direct drawing. The count includes a reset. For ordinary
clocks the host intersects the Blood pose bounds of both samples with
the saved camera. When that box covers at least half the view, direct
drawing continues for up to 120 submissions. The first narrower transition
immediately seeds fresh patch history with a complete upload. The bound
only predicts cost. Every selected change is still drawn.

Two distant marks can leave this box large even when little changes.
The periodic retry covers that case. Saved phase holds and fragmented
motion that starts below half the camera keep the shorter 24-submission
retry. Manual `view.patch()` always returns its requested damage mask.

### Canvas measurements

`PP_FRAMES=360 node sdk/bench-layer-canvas.mjs --zoom` alternates
full, auto, auto and full in headless Chromium. Each block measures
360 submissions after 12 warmups, then checks the final canvas against
an ordinary draw. Both sources use a saved 3,440 × 1,440 destination.
Ranges below cover the two runs of each mode.

| Source | Mode | Median submit ms | p95 ms | Pixels submitted per run | Patch calls |
| --- | --- | ---: | ---: | ---: | ---: |
| 1,720 × 720 highlight | full | 3.8–3.9 | 4.1–4.6 | 1,783,296,000 | 0 |
| 1,720 × 720 highlight | auto | 0.6 | 0.7–0.8 | 158,400–158,464 | 360 |
| 640 × 360 scattered | full | 2.3 | 2.6–3.0 | 1,783,296,000 | 0 |
| 640 × 360 scattered | auto | 2.3–2.4 | 3.8–4.0 | 1,783,296,000 | 39 |

Sparse submission time fell, though the browser submitted only 55.8–57.5
frames/s in automatic mode against 58.9–59.7 with full draws. Scattered
motion reached 60 submissions/s in both modes and had higher p95 cost
in auto. These measurements exclude actual display timing and power.
`node sdk/bench-layer-canvas.mjs --zoom --mixed` alternates dense and
sparse content and reads back every frame for correctness. One run
matched 180 of 180 frames across 93 patch and 87 direct submissions.
The additional readbacks make this unsuitable for timing comparisons.

### Saved playback cadence

The element selects samples at the animation frame timestamp when it
falls inside the current interval of visible playback. Otherwise it
uses callback entry time. Wake timers and adaptive sizing account for
the time already spent waiting. On the first saved frame, up to half
a sample of elapsed time counts towards the next pose. This preserves
the requested first sample even after a long startup and avoids
resetting the clock precisely on a pose boundary.

`PP_FRAMES=240 node sdk/bench-layer-canvas.mjs --zoom` traces callback
timestamps and arrivals. For these continuously changing 60 Hz sources,
`early` counts callbacks without submission, `skips` counts intervening
samples and `gaps` estimates missing 60 Hz callback periods. Set
`PP_ELEMENT` to an earlier element module to compare schedulers.

In two automatic highlight runs with b2788d8, 38 and 17 callbacks
produced no submission and 37 and 17 samples were skipped. Neither
trace had a callback gap. With timestamp selection, all eight local
blocks across both sources and both modes reached 60 submissions/s
with zero gaps, skips or empty callbacks. Median highlight submissions
took 0.6 ms in automatic mode and 3.8 ms in full mode. The test checks
final pixels. The [virtual display runs](LAYER-DISPLAY.md) separately measure compositor feedback, browser CPU and GPU board power. Physical presentation and whole-device energy remain unmeasured.

`node sdk/conformance.mjs` also drives 120 regular frame timestamps with
alternating 10 and 0.1 ms callback delays, skips three callbacks and
pauses for a minute. It checks every submitted sample starting from
the saved instant.

## Sharing layered views

Open one LFB1 or LFD1 scene and call `createRenderer()` for each camera.
Within one JavaScript realm, ordinary views share the validated Blood
program, index and drawing scratch. Each draw completes synchronously.
The host copies the selected pixel centres directly from Wasm into the
destination. Each view retains its own canvas or borrowed result and wake
cache. Closing the scene prevents new views. Existing views remain usable
until individually closed.

`scene.info.memory.shared` describes this policy for layered scenes.
`linearBytes` measures one Wasm instance and `programBytes` measures the
expanded program. A supplied editable ground or retained patch mode gives
each renderer its own instance. Different workers and separately opened
scenes also have separate memory. Set `limits.maxPixels` to the largest output area the host needs to reduce scratch allocation.

Run `node --expose-gc sdk/bench-layer-views.mjs` from the repository root.
The fixture is the two-layer 640 × 360 detail program from the progressive
benchmark. Each view writes a different sample into a caller-owned
137 × 55 buffer. A local Node 24 run gave these retained byte counts.

| Allocation | One view before | One view shared | 16 views before | 16 views shared |
| --- | ---: | ---: | ---: | ---: |
| Wasm linear memory | 6,553,600 | 6,553,600 | 104,857,600 | 6,553,600 |
| JS ArrayBuffer growth | 5,425,886 | 74,374 | 19,702,046 | 526,474 |

The benchmark records live Wasm memories through weak references and
samples Node's ArrayBuffer counter after forced collection. It checks the
combined pixel checksum, redraws in reverse order after scene closure,
then checks that no Wasm memory remains reachable after closing the views.
The source input is allocated before the baseline. These figures exclude
ordinary JS objects and browser or compositor resources. They describe
one scene with multiple views. A gallery of distinct paintings still
pays for each program.

## Peak memory during opening

Run `node sdk/bench-open.mjs` on Linux. Set PP_REPEATS to an odd count
between 1 and 49 for a longer run. Each row reports medians from fresh
Node processes. The parent prepares gzip and raw PP01 editions. Children
open a saved-request scene with a 137 × 55 output budget. Each restores
sample 617 and compares the frame checksum with the other representation.
Set INJECT_OPEN_PIXEL=1 to flip one output byte and exercise the comparison.

The loader now computes the PR01 identity from the same private snapshot
that the renderer opens. Callers may reuse the input immediately. Gzip
reads use 16 KiB views of that snapshot. The host keeps the validated PN01
geometry instead of parsing the panorama again.

Local Node 24.22.2 observations, three runs per cell. Both columns show the
increase in process high-water RSS during open, in KiB. The baseline
includes the input file, runtime binaries and Node startup. The old loader
was f8bf909. The last column is indexed Wasm linear capacity in bytes.
It is a separate measurement and cannot be added to RSS.

| Edition | Previous growth | Current growth | Indexed linear bytes |
| --- | ---: | ---: | ---: |
| North Mole gzip | 9,852 | 9,508 | — |
| North Mole raw | 8,100 | 8,096 | — |
| Displacement gzip | 31,384 | 33,644 | 11,403,264 |
| Displacement raw | 29,676 | 24,608 | 11,403,264 |
| Lighthouse gzip | 57,332 | 52,840 | 16,711,680 |
| Lighthouse raw | 49,028 | 37,104 | 16,711,680 |
| Hestvik gzip | 23,528 | 19,112 | — |
| Hestvik raw | 22,016 | 16,536 | — |

The raw lighthouse saved about one 12,226,134-byte file copy. Gzip
results varied. Displacement grew by 2,260 KiB. With 64 and 256 KiB feed
sizes it grew by 3,484 and 1,640 KiB respectively, while the lighthouse
saved 4,612 and 3,308 KiB. The 16 KiB setting keeps input chunks small.
The lighthouse gzip median open time rose from 113 to 141 ms in this
run. These samples do not establish a speed improvement.

The benchmark reads VmHWM from /proc/self/status. A process resource
usage counter inherited the generator's earlier peak and masked growth.
The reported growth includes decompression, parsing, compilation and
allocation through open. It cannot isolate the decompressor. drawKiB
includes first draw. retained is the change in Node ArrayBuffer bytes
after forced garbage collection. It excludes arbitrary JS objects and
does not measure peak usage. These historical runs used a complete inflated payload.
The indexed CPU loader has since changed as described below.

## Streaming indexed gzip in Chromium

Run `node sdk/bench-browser-open.mjs` on Linux with Playwright and
CHROME pointing at Chromium. An optional directory argument selects a
previous static SDK build. The harness launches a fresh browser for each
measurement, identifies the active renderer PID with a user timing trace
marker and reads that process's VmHWM before and after openEdition.
The input file, Wasm bytes and entry module are already loaded. Opening
includes dynamic imports, decoder initialization and validation. After
measurement it restores a PR01 request at sample 617 and compares the
137 × 55 frame checksum with Node. INJECT_OPEN_PIXEL=1 changes one byte
to exercise that check.

Local medians from three fresh headless Chromium launches per cell on
Linux. The scene was the SDK lighthouse fixture with a compact CPU view.
The three variants rendered the same pixels. All reserved 16,711,680
bytes of indexed Wasm linear memory.

| Loader and transport | Renderer high-water growth during open | Opening time |
| --- | ---: | ---: |
| 9ae6026, complete inflated copy | 50,588 KiB | 110.6 ms |
| Streamed, original gzip, two passes | 51,428 KiB | 136.0 ms |
| Streamed, gzip with 14-byte hint, one pass | 38,980 KiB | 87.1 ms |

The two-pass result shows that removing an explicit buffer alone does
not guarantee lower process memory. The browser owns decompressor
buffers and controls when to reclaim them. In a separate Node run the
two-pass and hinted lighthouse editions grew by 50,312 and 40,100 KiB
respectively. The Node benchmark emits a hint row for QFP2 inputs.

These are opening measurements for one scene and output budget. They
exclude GPU and browser processes outside the active tab, physical
presentation and power. The native gzip wrapper and public
openMedia discovery API still materialize the inflated payload.


## Indexed WebGL recovery

The SDK host and element now open indexed files through the same bounded
Blood loader as headless playback. A display scene keeps one expanded
program, index and two 1720 × 720 working planes. Each WebGL2 canvas
has its own textures. The host releases the compressed and inflated
transport after preparation. Restoring a context rebuilds its textures
from the resident program. The standalone legacy web player still has
its own loader.

Blood marks the working planes as GPU upload data whenever it builds an
atlas, including when overlapping displacement prevents use of that
atlas. The next CPU draw reconstructs the source plate or projected lookup
as needed. A canvas with a 2D context, an unavailable WebGL2 context,
sprites or overlapping runs uses software projection. Cropping and
viewport deadlines work across both paths. The working planes are shared
synchronously. Use a separate canvas for each live view. A display scene
reserves full working planes even under a small output budget.

Run `PP_DISPLAY=1 node sdk/bench-browser-open.mjs` to include loading
the SDK's light.pp through host.mjs, creating WebGL2 resources and
reading the first frame back. The harness routes requests to local files.
It compares the 137 × 55 result at sample 617 with a Node CPU render.
With three fresh headless Linux Chromium launches per build and SwiftShader,
the median increase in renderer VmHWM was 101,596 KiB at bd3db62 and
68,644 KiB with shared preparation. Median elapsed time was 176.9 and
160.5 ms respectively. The new Wasm arena used 26,607,616 bytes. These
figures exclude the GPU process and do not establish hardware power or
presentation performance.

`node sdk/conformance.mjs` loses and restores the indexed context three
times offline, changing camera and sample through the maximum u64.
It compares a second GPU canvas, the restored canvas, a 2D view and
fresh native processes, checks CPU and GPU deadlines and asserts no
Wasm growth or network requests. Set INJECT_INDEXED_GL=1 to perturb
one readback byte and exercise the mismatch check.
