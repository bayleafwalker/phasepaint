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

1. Load a saved drawing into a talk without editing a module. Bind named
   text and highlights to typed signals by stable ID. A missing measurement
   should be visibly unavailable. Test direct cue entry and saved overrides.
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
