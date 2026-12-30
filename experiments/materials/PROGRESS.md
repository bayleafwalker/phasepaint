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
