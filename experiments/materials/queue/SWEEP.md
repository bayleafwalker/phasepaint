# How much of the result depends on the outage clock?

Moving the outage matters. At 90 arrivals/s, retrying all failures every
500 ms dead-lettered valid messages for **69 of 201 outage starts**. Skipping
permanent errors while keeping that same retry interval did so for **all 201**.
The backlog bought some messages time. A longer explicit delay can buy it too.

We shifted one two-second outage from 0 to 8 seconds in 40 ms steps. Each run
used ten seconds of evenly spaced traffic, five workers, 50 ms service, three
attempts and one permanently invalid message in ten. Queue B was disabled.
Only valid messages sent to dead letter count as losses here.

| Policy    | Two waits (ms) | Starts with loss | Most lost | Mean attempts | Worst p95 (s) |
| --------- | -------------: | ---------------: | --------: | ------------: | ------------: |
| Retry all |      500 / 500 |               69 |        11 |       1,243.0 |         3.506 |
| Classify  |      500 / 500 |              201 |        13 |       1,069.0 |         2.394 |
| Classify  |      750 / 750 |                0 |         0 |       1,078.5 |         2.806 |
| Classify  |  1,000 / 1,000 |                0 |         0 |       1,074.9 |         3.044 |
| Classify  |  1,000 / 2,000 |                0 |         0 |       1,074.9 |         4.328 |

Each p95 is the nearest-rank 95th percentile from original arrival to
terminal outcome among **all valid messages**, including failures. The table
shows the largest such percentile across starts. Fast failure can shorten it.

## A stronger condition than a clean sweep

With one uninterrupted outage, the earliest third completion is the first
failure time plus both waits and two 50 ms services. One second followed by
two seconds therefore spans **at least 3.1 seconds**, regardless of backlog.
If the outage lasts at most 3.1 seconds, this model cannot spend all three
attempts on the same valid message inside it. A completion on the exact
recovery boundary succeeds.

At 90/s and three-second outages, two one-second waits lost valid messages for
201 starts. One second followed by two seconds lost none. At four seconds even
this longer policy lost messages for 21 starts, up to 40 in a run. At 60/s
the original 500 ms retry-all policy lost valid messages for every two-second
outage start. At 120/s it lost none, with a worst p95 of 7.342 s.

The tested starts are a deterministic grid. Their counts give no estimate of
incident probability. Queueing, correlated retry bursts, classification costs
or mistakes, multiple outages, deadlines, duplicate delivery and feedback
from retries into recovery need their own evidence. A wider retry window is
worth testing against a latency budget before changing a real system.

## Reproduce

Run from this directory using Node 24.

```sh
node --test sweep.test.mjs
node sweep.mjs
node sweep.mjs --csv > sweep.csv
```

[The sweep](sweep.mjs) computes 6,633 outcomes across 33 settings of rate,
duration, policy and delays, each at 201 starts. It keeps one sorted stream
of eligible work per attempt and assigns each job to the earliest free
worker. [The tests](sweep.test.mjs) compare fixed-delay cases with the
interactive model and nonuniform waits with a separate worker loop. The
CSV reports finish and latency in 3,600 Hz ticks. The experiment leaves
the interactive model and its defaults unchanged.
