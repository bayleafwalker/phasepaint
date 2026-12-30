# Research log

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
