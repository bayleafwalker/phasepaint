# Did the letters stay put?

The [first edition](https://github.com/bayleafwalker/phasepaint/tree/d35dcc557b0cdd18d90c9925ab42fc3b527a7300/present/stage)
and the [edition with editable projects](https://github.com/bayleafwalker/phasepaint/tree/e077ffdc238c5c982cfc8ab575257f6add61b0d9/present/stage)
share the same engine and paintings. Both ran in Chromium 159. Each
publication was rebuilt separately and matched its recorded hashes.

## What happened with the multilingual edition?

The [release](https://github.com/bayleafwalker/phasepaint/tree/91b59151e034393b46784fa2d73382149e7c5a4f/present/stage)
used for the [hosted measurements](../FINDINGS.md#the-harbour-in-four-languages)
ran offscreen in Chromium 159 with the GPU disabled. The first seven
one-minute rack windows passed. The [eighth window](rejected-headless-91b5915.json)
contained 599 canvas writes, 568 image changes and a 2,292.8 ms gap
between writes. The two-second limit rejected the run. The process
group hit its CPU quota in 585 of 645 periods. This records contention
without assigning a cause to the gap. This trial supplies no physical
presentation or energy reading.

The [repeat](rejected-headless-91b5915-second.json) stopped in minute
two. It had 765 writes and 710 changes that minute, with a 2,363.8 ms
gap. The group reached its quota in 516 of 600 periods.

On the [third run](rejected-timer-91b5915.json) a separate 100 ms timer
ran on the same browser thread. In the first minute, the canvas received
no writes from 26,704.9 to 32,698.4 ms. Of those 5,993.5 ms, **3,889 ms**
overlapped one stretch without a timer callback. The timer's longest gap
was 3,893.2 ms. The two gaps share time, but their edges differ. The timer
also stopped making progress for much of the pause. That observation
alone cannot distinguish a busy browser thread from a scheduling delay
or explain the rest of the pause. This extra observer changes the work
in the browser, so the results stay separate.

The [next ordinary run](rejected-headless-91b5915-third.json), with the
extra timer removed, passed the first five minutes. The sixth recorded
639 writes, 603 changes and a gap of 2,388.4 ms. Its process group
reached the CPU limit in 486 of 608 periods. All three ordinary trials
crossed the two-second limit. None of their windows count towards a
combined ten-minute result.

## What happened when we added the frame inspector?

The [frame inspector edition](https://github.com/bayleafwalker/phasepaint/tree/c966c3f519019bae1ee80baccdfb0337c915d2ea/present/stage)
uses the same engine and three works. It has **no complete ten-minute
display measurement**. The later [multilingual handout](../cross/) uses
the same engine too. These measurements belong to the exact editions
identified in each report.

On the Radeon RX 9070 XT and a 59.951 Hz Wayland output, a [short
check](smoke-c966c3f.json) passed all four conditions. In the four-second
rack sample the browser wrote 54 frames and the compositor reported 54
presentations. The sensor estimated 151.7 J for the board during that
sample. The [first long run](partial-display-c966c3f.json) lost feedback
in minute seven of the hold. It kept only the accepted windows.

The next run preserved a [rejected ferry window](rejected-display-c966c3f.json).
In 20 seconds Chromium submitted 218 writes, including 209 changes.
The longest gap between writes was 700 ms. The compositor reported
66 presentations with at most 201 ms between them, yet almost 15 seconds
at a window edge had no feedback at all. The interval between successive
presentations misses that gap. We cannot tell from these counters alone
why feedback stopped. A later attempt timed out at startup. Another
browser closed before the first sample finished.

One [GPU-disabled run](rejected-headless-c966c3f.json) also stalled.
In minute five the gap between writes reached 2,428.5 ms. The two-second
threshold applies even when the light and water reach every expected pose.
The [regression test](trial.test.mjs) replays each rejection and checks
that a short or incomplete run never qualifies for the long-run table.

A [second offscreen run](rejected-load-c966c3f.json) reached minute ten.
The longest gap that minute was 7,214.5 ms. The shared CPU group had
120 ms per 100 ms during the first eight minutes and 100 ms per 100 ms
during the last. Minute nine lacks comparable group counters. In the
last sample the group was throttled in 295 of 619 periods. These figures
include other processes and cannot identify the cause of the stall.
The nine completed windows do not earn a ten-minute result.

## Physical display on the earlier edition

**Yes.** On a 143.975 Hz Wayland output the [editable edition](display-e077ffd.json)
kept 57 letters in place for 601.838 seconds. All 9,584 canvas writes
passed the slot check. The lighthouse visited ten positions and the water
showed twelve patterns in every minute. The longest gap between writes
was 202.3 ms. Thirty writes fell between the timed samples.

| Condition | Sampled seconds | Writes | Changed images | Presentations | Browser CPU seconds | Board kJ | Board W |
|---|---:|---:|---:|---:|---:|---:|---:|
| All clocks held | 40.001 | 0 | 0 | 0 | 0.06 | 1.99 | 49.81 |
| Ferry crossing | 40.000 | 569 | 540 | 569 | 1.36 | 1.99 | 49.79 |
| Ferry held, water moving | 40.000 | 487 | 461 | 487 | 0.81 | 1.99 | 49.78 |
| 57 letters held, harbour moving | 600.063 | 9,554 | 8,655 | 9,571 | 16.91 | 30.19 | 50.31 |

During the post office hold, the 95th percentile of intervals between
presentations was 125.0 ms in each minute. The longest interval was
201.4 ms. This painting deliberately holds a picture for up to 166.7 ms.
Wayland counted 17 more presentations than canvas writes. A callback
covers the browser surface and can include controls. The measurements
cannot identify each displayed pose or establish when the panel lit up.

The board readings are estimates from an AMD GPU power sensor. The
ten sensor windows spanned 600.082 seconds and 6,001 intervals, with a
maximum sample gap of 187.4 ms. These readings include all work on the
board. A separate GPU-disabled control ran during the first part of the
trial. This single desktop run cannot attribute the 0.50 W difference
to the player, establish savings or predict battery life. The browser
used a 960 × 580 viewport with a roughly 532 × 266 CSS pixel painting.

The first edition failed the visibility requirement. During one twenty-second
ferry sample Chromium submitted 286 canvas writes and 271 changed images,
while Wayland reported zero presentations. Page visibility alone would have
accepted this run. We excluded its timing and GPU readings.

## Offscreen controls

Both editions completed the ten-minute hold in real time with the GPU
disabled. The observer checked the first 57 slots were occupied and the
last three empty on every canvas write. Every one-minute window included
ten positions of the lighthouse lamp and twelve water patterns.

| Report | Continuous seconds | Total writes | Longest gap | Sampled writes | Changed images | Browser CPU seconds |
|---|---:|---:|---:|---:|---:|---:|
| [d35dcc5](headless-d35dcc5.json) | 600.111 | 9,310 | 302.1 ms | 9,308 | 8,474 | 16.12 |
| [e077ffd](headless-e077ffd.json) | 600.044 | 9,461 | 198.4 ms | 9,460 | 8,581 | 13.76 |

Two writes in the first run and one in the second fell between the ten
sampled windows. The continuous check includes them. All four paused
windows in each run had zero writes. Browser CPU includes the observer.
Both editions reported 186 DOM nodes and 47 event listeners at all ten
minute boundaries. This limited check cannot rule out memory leaks.

The trials ran under varying loads. Their differences cannot establish a
speedup. See the [measurement method](README.md#what-the-counters-mean)
for the source transition count and what the browser counters can tell us.

## Recheck the reports

Build the publication from the linked source revision using the
[reproduction steps](README.md#reproduce). Use the resulting directory with
this revision's report reader, for example

```sh
node present/stage/device/report.mjs "$dir/talk" present/stage/device/headless-e077ffd.json
node present/stage/device/report.mjs "$dir/talk" present/stage/device/display-e077ffd.json
```

The reader checks the manifest, page and engine hashes and compares every
listed file with its manifest entry. Using another edition fails even when
both builds use the same engine and paintings.
