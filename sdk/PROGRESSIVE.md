# When does the moving base earn its keep?

For the larger test scene, the first visibly different canvas arrived
**724 ms earlier** with progressive loading. A viewer who went on to
open the full scene received 1,398 extra body bytes. The browser also
needed both editions in memory while switching. For North Mole the
opening edition alone cost 21 bytes more than direct delivery once
the page and runtime were included.

Use direct delivery for a small edition when readers want the whole
thing. A progressive opening makes more sense when it stands on its own
and takes appreciably less time to load. A smaller patch alone cannot
establish that.

## Reproduce

Build the [native reader](native/) and use Node 24, Python 3 and Playwright
with CHROME set to the Chromium executable. Run from the repository root.

```sh
node sdk/bench-progressive.mjs
PP_STRESS=1 node sdk/bench-progressive.mjs
```

The benchmark compiles a static directory, serves it on loopback and
checks the full canvas after each run against a fresh native Blood
process using the saved PR01. The test stops on pixel disagreement,
unexpected requests, a missing fallback or a failed upgrade.

The control uses North Mole. The stress case is a synthetic 640 × 360
program at 60 samples per second. It has 1,024 poses with one 30-pixel
span on each scanline. The second layer adds another 512 poses and an
independent clock. The full PP01 occupies 4,430,003 bytes before HTTP
compression. The synthetic pattern tests the transport and compositor.
No artistic or perceptual evaluation is implied.

## Local measurements

Medians from three fresh headless Chromium sessions per route and scene,
rotating route order. A second page in each browser context exercised
the real HTTP cache. All six warm routes sent zero additional body bytes.
The interrupted route ended the patch halfway through its declared body
and fetched the full file. Each cold run included the HTML, runtime and
requested media. The opening and upgrade have separate stopwatches.

| Scene and cold route | Opening bytes | Additional bytes | First draw ms | Changed canvas ms | Upgrade ms | Peak KiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| North Mole direct | 37,056 | 0 | 225.6 | 308.7 | — | 139,936 |
| North Mole patch | 37,077 | 1,742 | 237.0 | 320.0 | 25.2 | 143,028 |
| North Mole interrupted | 37,077 | 3,714 | 227.4 | 310.5 | 46.6 | 143,244 |
| Stress direct | 2,668,733 | 0 | 2,379.5 | 2,406.5 | — | 179,096 |
| Stress patch | 1,790,623 | 879,508 | 1,667.2 | 1,682.3 | 804.2 | 214,460 |
| Stress interrupted | 1,790,623 | 3,074,274 | 1,664.9 | 1,680.0 | 2,557.3 | 202,588 |

On the warm stress run, the direct edition changed after 92.6 ms and
the opening changed after 86.9 ms. Applying the cached patch took a further
71.5 ms from the upgrade request. Following a prior interruption, the
player checked the complete cached edition and opened it in 49.6 ms.
Before the cache check, the same route downloaded another 878,289 bytes
and took 810.5 ms. The full file digest prevents using an older edition
with the same URL.

For the cold stress patch, median growth in renderer high-water RSS during
the upgrade was 44,808 KiB. An earlier run before changing response
assembly, raw framing and cache handling measured 48,664 KiB. Multiple
changes and process variation prevent assigning that difference to any
one optimisation. Peak memory still exceeds direct loading substantially.

## Scope of the numbers

- PP_REPEATS sets an odd repetition count. PP_DELAY and PP_MBPS set
  simulated delay per response, here 20 ms plus body length at 10 Mbit/s.
  The server waits before sending each body. Concurrent requests have
  independent delays. This excludes real link contention and TCP startup.
- Counts sum encoded response bodies supplied by the test server, including
  the partial patch. Headers, framing and retransmission are excluded.
  Static assets use gzip except the already compressed base and patch.
- First draw records viewready. Motion requires reading back a different
  canvas from a later submission. Readback adds overhead. No physical
  presentation timestamp was collected.
- A Chromium tracing marker identifies the renderer process. Linux
  VmHWM includes the renderer's previous allocations, JS, Wasm, page and
  browser overhead in that process. It excludes other processes and
  device memory. The second snapshot follows the successful switch.
  Columns are independent medians.
- Real mobile transfer, power and memory limits remain open. The worker comparison
  below also uses local headless Chromium.


## Worker reconstruction

Compare the two upgrade routes under the same local conditions.

```sh
PP_WORKER=1 PP_REPEATS=5 node sdk/bench-progressive.mjs
PP_WORKER=1 PP_STRESS=1 PP_REPEATS=5 node sdk/bench-progressive.mjs
```

Each row reports medians of five runs. Callback gap is the longest
interval between animation callbacks overlapping the upgrade. Draw gap
measures the longest interval between actual submissions, including the
first detail draw. A held pose can produce a long draw gap while callbacks
continue normally. North Mole deliberately holds poses. The synthetic
stress scene requests a new pose every 16.7 ms. Both measurements concern
browser scheduling. Neither observes physical display presentation.

| Scene | Cache | Reconstruction | Upgrade ms | Callback gap ms | Draw gap ms | Peak KiB |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| North Mole | Cold | Main | 25.1 | 16.7 | 72.7 | 138,820 |
| North Mole | Cold | Worker | 50.9 | 16.9 | 83.3 | 140,800 |
| North Mole | Warm | Main | 4.3 | 16.7 | 31.3 | 138,260 |
| North Mole | Warm | Worker | 11.6 | 16.7 | 38.4 | 140,168 |
| Stress | Cold | Main | 796.3 | 38.2 | 38.5 | 214,944 |
| Stress | Cold | Worker | 799.3 | 26.4 | 26.4 | 208,028 |
| Stress | Warm | Main | 74.3 | 39.3 | 39.8 | 213,840 |
| Stress | Warm | Worker | 79.4 | 32.9 | 32.8 | 206,956 |

For the large cold upgrade the worker cost another 189 compressed body
bytes and reduced the median longest draw gap by 12.1 ms. The opening
kept playing while the worker applied the patch. The remaining gap
still exceeded one 60 Hz frame. The main thread still validates and
opens the reconstructed program, indexes poses and draws the switch.
The small edition incurred worker startup cost without an improvement
in callback spacing. These two fixtures do not establish a general
size threshold.

The earlier five-run stress comparison with a byte-at-a-time CRC loop
had cold draw gaps of 45.2 ms on the main thread and 33.6 ms with a worker.
The current reader uses slicing by eight on buffers of at least 1,024
bytes. It lazily allocates an extra 8 KiB table per JS realm. Input and
section checks remain enabled. The media tests compare 512 combinations
of offsets and lengths with zlib. Run-to-run variation and scheduling
can affect the gap measurements.

Each route verifies the final pixel buffer against a fresh native process.
The worker tests also interrupt a pending upgrade, force a missing module
and block worker construction.

### Upgrade stages

```sh
PP_STAGES=1 PP_STRESS=1 PP_WORKER=1 PP_REPEATS=5 PP_MBPS=500 node sdk/bench-progressive.mjs
```

The benchmark marks temporary served copies. Each duration runs from the
named mark to the next. Missing or reordered marks fail the run. Instrumentation
changes script sizes, so use ordinary runs for payload accounting.

For the 4,430,003-byte synthetic detail package, the cold median media
opening stage included the private snapshot, file and section checks,
discovery and retrieval of the cached Wasm module. It took 12.1 ms on the
main path and 14.4 ms after worker reconstruction over three runs. With
the reader reusing the checked DATA CRC for PR01 identity, five runs gave
6.8 and 8.1 ms respectively. The worker path also spent 3.8 ms on the
separate target digest, 2.0 ms instantiating and copying, 0.7 ms in Blood
indexing, 2.6 ms inspecting poses and 0.9 ms on the initial detail draw.
The longest submission gap on that path had a median of 18.1 ms.
These local Chromium timings include scheduling variance. They measure
submission and give no evidence of physical presentation timing.

The PP01 reader still validates both sections. For DATA of at least
4,096 bytes it combines the checksum of the directory and metadata with
the verified DATA checksum using cached zero-byte shifts. Raw files and
smaller packages retain the direct checksum. The wire format is unchanged.

### Blood layer inspection

The same 4,430,003-byte synthetic detail fixture ran five times per
configuration before and after the shared Blood routine. On the new
path, `indexedMs` includes the layer summaries and `inspectMs` covers
aggregation and event edges. The table adds the two stage medians to
compare equivalent work. The initial validation stage stayed at 0.7 ms.

| Reconstruction and cache | Inspection before / after (ms) | Longest submission gap before / after (ms) |
| --- | ---: | ---: |
| Main thread, cold | 2.8 / 1.2 | 30.3 / 30.0 |
| Worker, cold | 2.9 / 1.3 | 20.4 / 18.3 |
| Main thread, warm | 2.6 / 1.2 | 35.6 / 37.1 |
| Worker, warm | 2.7 / 1.3 | 22.4 / 24.7 |

The browser now reads the validated spans in place and avoids copying
the expanded program to JavaScript for inspection. The Wasm module
grew from 30,491 to 31,942 bytes. The local headless Chromium results
support faster inspection. Submission gaps varied in both directions.
No physical presentation or battery measurement was made.
