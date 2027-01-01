# Research log

## 1 January 2027 · The order behind a count

The [two-queue recorder](event/posix/) gave one of 18 letters higher
priority. The kernel moved B8 ahead of B1. All 171 samples across eight
columns matched the original recording. Checking event 21 revealed the
difference. In a separate pair, a retry spent just 12,990 ns back on the
rack. The [living diagram](../../present/stage/counter/) follows the
pickup order. [Closing time](event/posix/examples/) lets an author compare
the rack and the delayed count in the two published offline editors.

## 1 January 2027 · The slide and the painting

[The last crossing](https://kotona.app/phasepaint/) takes two different
readings from this lab. A tenth-second observation turns six painted
shutters to reveal 57 envelopes. The next one leaves 49. A separate pair
of exact event histories drives both branches of a sorting diagram.
At event 1,591 the letter has reached its last attempt. The two recovery
edits differ by one tick.

The [source and findings](../../present/stage/) cover what a host must
carry, what a link can preserve and where a painting needs help from its
host. The article, slide and standalone painting reuse identical LFB1
programs. The simulation and the compiler stay on the author's machine.

## 30 December 2026 · What did the retry buy?

Five workers, 50 ms service, three attempts, 500 ms retry delay, 90 arrivals
per second for ten seconds. One in ten messages is permanently invalid.
For the second comparison only, otherwise valid attempts that finish in
[4 s, 6 s) also fail. All return to the FIFO tail after a delay unless
attempts run out. The classified policy skips retries on permanent errors.

| Service | Policy | Attempts | Delivered | Dead | Last completion |
| --- | --- | ---: | ---: | ---: | ---: |
| Healthy | Retry all | 1,080 | 810 | 90 | 11.717 s |
| Healthy | Classify | 900 | 810 | 90 | 10.039 s |
| Outage | Retry all | 1,244 | 810 | 90 | 13.039 s |
| Outage | Classify | 1,068 | 797 | 103 | 11.167 s |

The extra backlog makes a useful difference for message 357. Under retry
all it fails at 4.200 and 5.150 seconds, then succeeds at 6.889 seconds.
Classification frees up workers. All three of its attempts complete during
the outage, the last at 5.506 seconds. Thirteen additional valid messages
end up dead. That result depends on the outage, timing convention and fixed
retry interval. It suggests trying an explicit recovery delay or admission
control before assigning any virtue to a congested queue.

The Node tests cover the original 18 controls and compare completion order
against a second scheduling method. The native and JavaScript readers agree
on random access to sampled signals across the original 18 plus four new
runs, restart block edges and an eight-hour sparse synthetic series.
The readers also reject malformed examples. This checks sampled state.
It does not prove that the simulator describes a particular broker.

### How large is a recording?

Eight unsigned 32-bit channels sampled every 100 ms for eight hours including
the final endpoint give 288,001 rows. The raw matrix takes 9,216,032 bytes.
Measured with `node recording/bench.mjs`, Node 24, gzip level 9.

| Synthetic input | Recording bytes | Gzip bytes |
| --- | ---: | ---: |
| Idle | 40,556 | 2,237 |
| Counter burst at the start of each hour | 46,184 | 5,578 |
| Every field changes on every sample | 10,081,181 | 1,400,231 |

The dense case costs more than a plain matrix before compression. The
recording makes a bounded seek possible **after** it is in memory. Whole-file
gzip is a transport measurement, not a random access index. No visual,
audio or host bytes are included. The benchmark runs in accelerated logical
time. It says nothing about eight hours of battery life.

### Next comparisons

Use the same recording in a lecture and a stand-alone figure. Hold at ten
seconds and change the painting clock independently. Export a handout, open a
link to a later cue in a fresh browser, and disconnect. Test drawing,
authoring and approved audio independently, then together. Keep the queue
model out of the replay-only build.

## 30 December 2026 · A drawing across hosts

The [one-file talk](offline/README.md) includes eight cues, seven sampled
runs and three small Blood paintings. A first build weighed 119,272 bytes
(63,060 gzip). With the network off, the browser compared six counters at
1,368 cue/sample positions. At two seconds the RGBA values of all three
paintings agreed with their separately opened Wasm programs. The drawing
desk's example source was 2,973 bytes. It exported an 18,098-byte reader.
Reopening, geometry edits, clipping, stale proposals, locks, print and
reduced motion are covered by [the studio checks](studio/check.mjs).

**Separate static loads.** These are sums of distinct requested files in a
cold Chromium tab, including HTML, CSS, modules and data, before headers.
The right column estimates compressing each file with Node gzip, keeping
the original when smaller. No external audio, cache hits or editor code.
The talk opens the interruption cue with Last Ferry. The room opens the
harbour with its history selector.

| First view | Files | Original bytes | Individually compressed estimate |
| --- | ---: | ---: | ---: |
| Embedded figure in its own page | 9 | 30,823 | 12,552 |
| Talk | 14 | 76,147 | 43,613 |
| Handout | 14 | 41,431 | 18,460 |
| Room | 11 | 1,022,195 | 994,051 |

A separate [silent local fixture](host/audio-check.mjs) kept playing while
changing the painting and pausing motion. A broken audio file left the
rendered picture intact. The browser contacted no third-party provider.
An authorised live station still needs testing with its actual redirects
and browser support.

### A painting has more state than its current frame

At 02:18, switching between the two histories of Talvisatama changes
81,910 pixels, all in water. At 03:20 the histories render identically.
At 11:30 they disagree in 14,752 pixels. The first and last observations
are exactly 23 cycles of the local 24-second animation apart. Replacing
the history with the visible state at 03:20 would lose the later divergence.

The [harbour and waterfall](harbour/README.md) matched the external
Python reference in 2,640 full-image Chromium comparisons. These use a
specialised new JS adapter for verified scene data. On a shared machine,
the waterfall's warm 95th-percentile draw and canvas write reached 67.3 ms
in one run, exceeding the 41.7 ms available at 24 Hz. Pixel agreement does
not settle sustained playback, compositing costs or mobile energy.

The [spatial experiment](spatial/README.md) matched 230 full WebGL2 readbacks
and 21 independent world-cell samples. A parked camera issued no draws in
24 successive updates. The plate was explicitly frozen outside an authored
rectangle. An unbounded change in global lighting would invalidate that
assumption. The results count submitted areas. They cannot establish GPU
power consumption or support in the unpublished local SDK.

### Where to take the work next

1. [Drawings and recorded readouts](#30-december-2026--the-recording-on-the-desk)
   now travel between the desk and the talk. Test author comprehension of
   names and units before adding more ways to encode a reading.
2. Seek both sides of a branch at the first event that differs. Compare
   sparse event recording, sampled runs and recomputation. The native
   reader currently handles point samples only.
3. Examine long idle periods, canvas memory and wakeups in the actual room.
   Keep the frame comparison harness intact when optimising a painting.
4. Compare the same editable source across the browser reader, handout
   and a second native host. Check line breaks, connection endpoints,
   reading order and cue-local ink separately.
5. Exercise a clean static release and offline restart. Record the size of
   authoring, playback, optional artwork and the acquisition cost per view
   separately. Document remaining real-device and artist studies.

## 30 December 2026 · The recording on the desk

At **Retries**, the sorting office has 57 messages waiting, five workers
busy, eight messages on delay, 764 delivered and 66 dead. Rename Inbox,
move its box, scrub the recording and take the drawing back to the talk.
The readout follows the same object. Its binding names a signal, unsigned
32-bit value type and unit. Only the recording supplies the number.

- [Browser round trip](host/edit-check.mjs) covered a new layer name,
  per-view choices, two successive disconnected HTML downloads and a return
  to the editor with the saved recording positioned at 10.1 seconds.
  The desk also checked all 171 samples of the retry run after disconnect.
- [Offline playback](offline/check.mjs) checked 1,368 cue/sample positions
  forwards in the counters and backwards in the drawing. [Failure tests](acceptance/)
  caught an extra stylesheet request on every navigation. Keeping the sheet
  mounted eliminated those requests. All eight views now work in a prepared
  tab without transport. Missing, truncated and unbalanced runs clear the
  old reading. Repairing the source and revisiting the cue restores it.
- [C99, Node and Chromium](recording/FIFO.md) agreed on 14,532 typed
  readings at 2,422 selected times across seven runs. C resolves signals.
  The browser lays out the text and renders the drawing.

### What the presenter pays for

Small publication, Chromium 158, cache disabled. Each row after the cold
open gives additional resource bodies, excluding HTTP headers. The estimate
uses the smaller of original and individually gzipped bytes per resource.
Run `node publish.mjs`, `node check.mjs` and `node offline/bundle.mjs`.

| Action | Requests | Body bytes | Estimated compressed bytes |
| --- | ---: | ---: | ---: |
| Open the talk at the interruption | 14 | 81,447 | 45,412 |
| Show the drawing | 5 | 25,945 | 10,051 |
| Prepare everything for disconnection | 9 | 160,484 | 83,623 |
| Total for that tab | 28 | 267,876 | 139,086 |

Preparation also fetches the complete download template for saving offline.
This duplicates some bytes. Taking just the one-file talk costs 140,642
bytes, or 69,436 bytes at gzip level 9. The preview modules add 6,667 bytes
to the desk before compression and 2,895 bytes with individual gzip.
The shared Wasm binary loads once per tab across all three small paintings.

### Handover for the event comparison and 20:50 review

[Three regression cases](queue/branch-time.test.mjs) constrain the next
reader. At 3,600 ticks per second, classifying at tick 540 sends #10 straight
to review. Waiting one tick commits a retry. The first sampled difference
is at 200 ms. For #357, end the classified outage at ticks 19,820 and
19,821. Both display as 5,506 ms. Only one event changes, from delivery to
a dead letter. The first distinct sample appears at 5,600 ms. Switching
off the unclassified outage at tick 21,561 changes the policy while leaving
the entire event history and the sampled bytes unchanged.

Keep the exact ticks, event ordering and decision cause in the next
experiment. A count alone cannot identify a letter. For the review, repeat
the disconnected two-save journey and check the reverse seeks on the
release files. Record any size change from this baseline. Keep the public
article and the first offline edition as independent references.

### A cold start for the editor

[The queue kit](offline/README.md) takes 102,317 bytes zipped. The two
applications run straight from disk. The editor alone is 78,650 bytes
(26,094 gzip). Two builds produced identical archives. The five-painting
workshop and the minimal edition produced the same 140,642-byte talk.

In the [extracted kit test](acceptance/field-check.mjs), the desk opened
the actual 10.1 s recording with 49 waiting. Its built-in example shows
57 at 10 s. Editing Inbox changed only the label and revision. The route
still cycled every 1,600 ms. A fresh browser opened the edited talk with
57, switched to zero under one attempt and returned to 57. At 10.1 s
the saved recording matched the original. Only three local HTML documents
were requested across both browser processes.

[The blank desk test](studio/offline-check.mjs) covered drawing, ink
undo, editing the saved source and opening its exported reader on its own.
For the 20:50 review, include the cold-start desk check alongside the talk
and preserve the small kit as a separate baseline. A browser file picker
and manual saves are still required. No shared server state is involved.

### How much time can the editor throw away?

[Recovery sweep](queue/RESOLUTION.md) across three arrival rates.
Among 514 adjacent pairs chosen at worker completion times, 478 changed
the event history. Only 38 changed final counts. In 32 of those 38,
the two times round to the same millisecond. In a separate exhaustive
round-trip test of 21,600 individual pins, storing the nearest millisecond
changed 429 histories and 37 final counts. A second FIFO scheduler agreed
on the letter, attempt, time, result and reason of all 21,233,470
completions. These are model fixtures.

For the event reader keep #10 and #357. Add #412 as a control if useful.
Recover at ticks 16,760 and 16,761 in the classified 90/s model. Both
runs drain at the same instant with identical final counts. One extra
retry makes 432 of 900 letters finish later. At 60/s, tick 18,780
exercises multiple completions at the same instant. Test tie ordering
before exposing a step-by-event control.

## 30 December 2026 · Events are not samples

The [portable event comparison](event/README.md) keeps the scheduler recipe,
exact ordered events and MTS1 sampled counters in one bounded JSON package.
It seeks by event ordinal or integer tick, so a seek can stop part-way through
a tick and expose the first decision affected by an edit.

| Case | First event difference | First sampled difference | Event payload / gzip | Sample payload / gzip |
| --- | --- | --- | ---: | ---: |
| #10 | No. 38 at tick 540 | 200 ms, 50 ms later | 25,640 / 13,433 B | 2,335 / 1,314 B |
| #357 | No. 1,591 at tick 19,820 | 5,600 ms, 94.444 ms later | 24,848 / 12,837 B | 2,262 / 1,268 B |

The exact JavaScript projection was recomputed from the pinned queue model and
matched all four histories. The existing independent C99 MTS1 reader matched
684 sampled rows and 5,472 typed values. A separate policy oracle also matched
all four exact histories using an ordered agenda and worker queue without
importing the production scheduler or ledger; its scope is the frozen single
A-lane study, not a production-broker proof. The offline Chromium harness
opened one local document, stepped the comparisons, saved and reopened them,
and left the old comparison visible after a malformed upload. The standalone
HTML is 177,923 B, or 80,484 B at gzip level 9. The portable format and
validity rules are in [FORMAT.md](event/FORMAT.md).

## 30 December 2026 · Idle work is a scheduling problem

The harbour optimisation keeps the old full-frame implementation as the
reference and adds explicit opt-ins. `drawPair` paints the shared local
materials once before applying two branch histories. Merged colour tables,
row patches and dirty rectangles preserve the pinned RGBA hashes across all
2,640 reference images. Dirty writes cover 576,512 of 1,238,400 pixels in
12 conservative rectangles for Kipinäkoski. Snow disables that option because
its particles can move outside stationary effect masks.

The controlled viewer clock is the strongest result. One visible branch made
24 visual callbacks and 24 canvas writes in one logical second, while a split
view made 24 callbacks and 48 writes. The old control made 60 callbacks and
48 writes in both states. Scrolling the stage away produced zero callbacks,
writes or pending tasks while the clock advanced 28,812,345 ms. These are
operation counts, not battery or energy measurements. The candidate colour,
patch and pair strategies remain opt-in because their timing advantage varied
by scene and they are not a substitute for a real device study. Details and
reproduction commands are in [PERFORMANCE.md](harbour/PERFORMANCE.md).

## 30 December 2026 · A second host is a handout, not parity theatre

[`native-host/`](native-host/README.md) now exports a saved drawing to a
selectable Cairo/Pango PDF, UTF-8 reading-order transcript, inspection JSON,
editable drawing source and an optional directly sought GLES3 painting view.
The browser → native handout → browser journey resolved four connector paths
and moving marks within 0.0001 drawing units after edits. Finnish, Arabic and
Japanese labels shaped with zero missing glyphs. A truncated recording kept
the diagram printable and rendered the bound value as **Unavailable**.

Seven native GLES and browser WebGL views covered the checked-in shader in
the 1.98 gigapixel Night Mail and 4.95 terapixel Drifting Static worlds.
Across 293,576 RGBA channel values, 3,423 differed by exactly one level
between Mesa llvmpipe and Chromium ANGLE SwiftShader. A seek to tick
5,760,000,000,137 matched tick 137 within the native renderer. Typography
still depends on local fonts and can wrap differently across hosts, so this
does not claim SDK pixel parity.

## Handover for the 20:50 review

The research branch now has independently usable event, harbour, authoring and
native-host paths: event-level branch inspection, measured harbour scheduling,
an accessible recorded-data drawing desk, and a native handout/GLES host.
Run the clean-checkout recipe with Node 24, `npm ci`, `TEST_CHROME=/tmp/chromium`
and `node --test */*.test.mjs`. Optional harbour pack tests require the pinned
Listening Room checkout described in [harbour/README.md](harbour/README.md);
the generated packs are intentionally ignored. The published article and
both main branches remain untouched. Remaining work is real-device energy
measurement, broader font-fallback tests, richer authoring trials, and
validation of policy semantics outside the frozen single-lane oracle.

## 30 December 2026 · The wire has an independent reader

The event study now includes [`mev1.c`](event/mev1.c), a bounded C99 reader
for the MEV1 byte format. It validates the header, exact record count,
monotone ticks, message IDs, event kind/reason, worker and attempt fields,
then exposes a small JSON summary. The test compiles it with `cc`, feeds all
four exact histories and rejects bad magic and truncation. Seven event tests
pass. This is independent wire validation, not an independent reimplementation
of the queue policy; `ledger.mjs` remains the semantic reader.

## 30 December 2026 · A handout can contain the whole talk

The native host now supports `--all-cues`. It exports each authored cue into
its own directory with a PDF, editable drawing, reading-order transcript and
inspection report, plus a bundle manifest keyed by stable cue and object IDs.
The existing offline browser → native PDF → browser check now verifies every
demo cue as well as the single-cue path. This makes the native host useful as
a portable handout path without pretending it is the browser SDK.

The public harbour viewer now opts into conservative dirty rectangles for the
waterfall. A browser harness measured 5,273,984 submitted pixels per canvas
over the controlled playback window, compared with 6,192,000 for five full
frames, while retaining the exact 78,241-pixel history difference at the
Kipinäkoski witness. The harness waits for the named painting to finish
loading and therefore does not turn network or decode latency into a timing
assertion. This remains a submitted-area measurement, not an energy claim.

## 30 December 2026 · A measured WebGL room host

`harbour/webgl.mjs` is a deliberately small second presentation host. It keeps
the Harbour room as the source of truth, uploads the first RGBA frame to a
WebGL2 texture, and then uses `UNPACK_ROW_LENGTH`/skip offsets to upload only
the room's conservative dirty rectangles. A Chromium harness read the texture
back after three seeks (tended 450,000 ms; unattended 690,000 ms; tended
810,000 ms). The first frame submitted 1,238,400 pixels in one upload; both
dirty frames submitted 576,512 pixels in 12 uploads, and all three SHA-256
readbacks matched the room's exact RGBA output. This demonstrates a measured
browser GPU upload path, not SDK parity or an energy result; the canvas still
depends on WebGL2 and the room's existing CPU render.

## 30 December 2026 · The authoring surface is inspectable offline

Authored boxes, ovals and text now expose stable object IDs and `role="img"`
labels in the browser and standalone reader. Signal-bound objects include the
typed value or **Unavailable**, while ink remains decorative (`aria-hidden`) to
avoid duplicate narration. The cold offline harness verified complex markup,
keyboard creation, ink undo/redo, a missing-signal state, source re-edit and
isolated reading with 10/10 studio tests passing. This is an accessibility and
failure-surface improvement; it is not a claim that arbitrary user SVG or
markup is safe to execute.

## 30 December 2026 · A handoff can survive a bad painting

The browser talk now has a cold recovery check for optional painting material.
After the talk is open, the harness replaces `reed-light.qfp.gz` with a corrupt
body. The recording remains readable at 57 waiting, navigation still reaches
the next cue at zero, and the same painting recovers after the fault is removed
without reloading the document. This keeps the data/presentation boundary
explicit: a bad image is reported locally and does not erase the talk state.

The native handout bundle now records each cue's painting handoff in
`manifest.json`: world ID, requested tick, full world dimensions, camera,
RGBA digest and native driver. A cold `publishAll` export sought the
4.95-terapixel Drifting Static world at tick 5,760,000,000,137 and verified the
same digest and metadata in every cue's inspection report. Invalid recording
data appeared as **Unavailable** in both the PDF and reading-order transcript;
re-exporting with the repaired recording restored the typed value. This is a
portable handoff and recovery contract, not browser/native pixel parity.

## 30 December 2026 · Final publication recipe

The final integration was repeated from a fresh shallow clone of the research
branch with Node 24 and `npm ci`. The complete test glob reported 63 passes and
7 intentional skips for absent optional Harbour packs. The static publisher,
offline bundle/check, browser recovery harness and native handout check then
passed in sequence. The disconnected reader made zero sidecar requests and
the publication check verified the three small painting frames, eight cues,
keyboard presentation, independent clocks and 320–1280 px layouts.

The 20:50 handover is therefore reproducible from the branch tip, the
standalone talk and lab archive are saved as separate Library deliverables,
and the only material claims still open are real-device energy, broader font
fallback and artist studies, plus policy semantics beyond the frozen oracle.

## 30 December 2026 · Integration and follow-up

With the pinned Harbour inputs, the original 70 tests passed without skips.
Three new [policy checks](event/README.md) extend independent replay to all
72 shared-worker settings and two histories with live policy changes.
The independent verifier rejects swapped simultaneous arrivals even when
both lane FIFOs are valid. Real brokers remain outside this model.

The [physical playback run](harbour/DEVICE.md) captured board energy and
Wayland presentation timestamps on a desktop GPU. Uploading fewer pixels
did not establish an energy saving. Keep the hardware comparison separate
from the headless WebGL readback and native handout tests.

[Typography checks](native-host/README.md) cover two Linux font profiles,
Chromium and Pango, including glyph fallback and PDF extraction.
Line breaks varied across hosts. Check other operating systems before
relying on a particular break. The [revision exercise](acceptance/REVISION.md)
replays an authoring workflow in three disconnected editor sessions.
The remaining usability question needs observations from artists.

Run the additional checks from the materials directory after the default
publication. The native host instructions list its dependencies. Use
`node lab.mjs` last because it replaces the default edition with five paintings.

```sh
node event/build.mjs
node event/verify.mjs event/dist/*.queue-comparison.json
node event/browser.mjs
node acceptance/revision-check.mjs
node native-host/typography-check.mjs
FONTCONFIG_FILE="$PWD/native-host/serif-proof.conf" node native-host/typography-check.mjs
node lab.mjs
node acceptance/lab-check.mjs
```

## 1 January 2027 · From event order to an interactive diagram

The [policy replay](event/README.md#independent-policy-replay) checked 216
additional shared-worker histories and 730,212 ordered events. A one-tick
shift changed 44 of 72 histories. In 29 the final counts and finish time
still matched. [Inspect one pair](https://bayleafwalker.github.io/phasepaint/present/tick.html)
letter by letter. The full materials suite passed all 74 tests with both
generated Harbour packs, including the native C and Chromium comparisons.

The [browser workshop](../../present/) reads both original queue recordings
and exports an editable show or a standalone diagram. Chromium and Firefox
passed the same A4 and US Letter handout checks on Linux. On the [AMD
desktop](../../present/DISPLAY.md), 18 successive plays completed all 108
cues. The GPU measurements do not establish an energy saving. Keep mobile
power, non-Linux font fallback, observations with independent artists and
deployed broker behaviour open.

## 1 January 2027 · Does the printed painting match the browser?

The first seven small views passed on an RX 9070 XT. At the actual
860 × 360 handout size, up to eight channels differed by one level
between WebGL and native GLES. The count varied between runs. The
viewport adapter now requests high precision for both palettes and
rounds the output once to eight bits per channel.

Across three fresh [hardware runs](native-host/README.md#same-model-gpu-check)
all 5,247,176 channels in 11 views matched on each pass. The PNG and
the embedded PDF image matched native readback exactly. Both hardware
and software passed the 230 partial-versus-full comparisons and 21
individual cell checks. SwiftShader versus llvmpipe still differs by
one level in nine of 293,576 channels. The hardware result covers this
GPU and these samples only.

A partial device name, forced llvmpipe, a flipped bit during a repeated
seek, a persistent one-bit WebGL change and a damaged extracted PDF
image each failed the corresponding check. The materials suite now
includes a device identity test and passes 75 tests with both packs.

## 1 January 2027 · Share a recording across two workshops

[The last crossing](../../present/stage/) uses the queue kit's recordings
to direct a compiled painting. Compare the fourth and fifth slides of
the [editable exercise](../../present/stage/#package-the-talk-for-offline-use).
At ten seconds the first rack holds 57 letters. The second is empty.
The [drawing desk](README.md#edit-the-slide-against-its-own-data) can
show the other counts that a viewer needs to explain the difference.
It binds six signals to SVG objects. Both readers accept the recordings
without translating them into a new format.

Adding a timing-only reader exposed two packaging errors. The materials
publisher rejected a new named export. The inline current editor had two
functions called `open`. Both build again. A [regression test](offline/publication.test.mjs)
adds an unexpected export, verifies the publisher still stops and checks
that the last good edition survives unchanged.

All 76 materials tests passed with both Harbour packs and the native C
reader. The [queue kit](offline/field.mjs) built twice at 103,040 bytes.
The [lab](lab.mjs) built twice at 2,526,707 bytes. Each pair matched byte
for byte. The extracted queue exercise completed three editing sessions
offline. The extracted lab passed the six direct-file and four served
checks. These exercises test revisions and saved bindings. Independent
artist sessions are still needed to evaluate usability.

## 1 January 2027 · The same counters hid a different pickup

The [Linux experiment](event/posix/) gave five workers two real POSIX
queues and eighteen synthetic letters. In one run B8 had priority. At
record 21 the first pickup on B switched from B1 to B8. All 171 sets of
eight sampled readings still matched. With equal names and opening times
the two exported files were byte-identical. An independent replay of the
event log rejected the priority run under the ordinary rule. Keep the
ordered log when the question concerns which letter moved.

Three retained histories and ten further trials per policy exercise
selection, ownership, service times and the retry boundary. A deliberately
late rule change exposed a hole in the reader. It now rejects the change
on the second attempt even when the totals balance. The materials suite
passed all 81 tests with both generated Harbour fixtures. These results
cover this local queue experiment. Worker loss and broker
acknowledgements still require separate observations.

[The evening post](../../present/stage/counter/) uses the two pickup
orders to direct the same kind of compiled scene as Last Ferry. Its
animation gives each pickup equal time for reading. The log retains the
observed nanoseconds. In a separate [exercise](event/posix/examples/)
the 10.4-second rack was empty in both views. The desk's other bindings
revealed the retry waiting to return. Both projects reopened after
edits without a connection.
