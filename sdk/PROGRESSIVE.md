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
- Real mobile transfer, power and memory limits remain open. Next measure
  whether reconstructing detail off the main thread avoids a visible stall,
  including the additional worker memory and handoff cost.
