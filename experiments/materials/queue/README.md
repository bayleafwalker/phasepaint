# What does a retry buy?

[Open the comparison](index.html) on a static host. To use it on an offline
machine, run `node build.mjs` here and open `dist/index.html`. The latter
contains the CSS, model and interface in one file. Both versions use the
same JavaScript. No server-side simulation, dependencies, fonts, accounts or
remote media are needed at playback.

## Try three messages

1. Select **First split**. At 0.150 s, item #10 fails permanently. Retry all
   starts a delay. Classify sends it straight to dead letter. At 0.200 s the
   sampled counters first disagree. At 0.151 s an exact query can already see
   the decision.
2. Select **Split outcome #357**. Retry all leaves this valid item in the
   queue long enough for the final attempt to succeed at 6.889 s. Classify
   spends all three attempts during the outage. Its last one fails at
   5.506 s. Select either event to see the rest of the system at that instant.
3. Select **Recovered #372**. Under classification the last attempt finishes
   at 6.017 s, just after the same dependency becomes available again.

With the outage enabled, classification saves 176 attempts and costs 13
successful deliveries. Disable the outage and it saves 180 attempts with no
change in final deliveries. This is a counterexample to treating total work
as the only objective. Real workers may observe different faults, timing and
classification error rates.

The [delay and outage sweep](SWEEP.md) checks whether changing the retry interval protects valid messages across 201 outage starts.

Enable **Share with queue B** to add independent demand. Each B message takes
twice as long as an A message. Select **B waiting** in the chart and follow
**Shared #B1**. Both lanes draw from the same five workers.

Play starts only on request. Moving the slider pauses. Left and right step a
sample, or 10 ticks with Shift. The chart joins 100 ms observations. The
table uses exact event times. Choosing **Classify from here** changes future
decisions from the cursor onwards while preserving retries already scheduled.

## Use the model

The [model](model.mjs) is a standalone ES module. A caller supplies all time.
It imports nothing and reads no clock, storage, network or random source.

```js
import { simulate, branch, compare, TICKS_PER_SECOND } from "./model.mjs";

const left = simulate({ outage: true });
const right = branch(left, { classified: true });
const { first, sample, delta } = compare(left, right);

console.log(first.tick, sample.tick); // 540, 720
console.log(delta); // { attempts: -176, finish: -6740, done: -13, dead: 13 }
console.log(right.trail(357).at(-1)); // dead, transient, tick 19820
console.log(right.stateAt(10 * TICKS_PER_SECOND).row);
// [900, 112, 5, 0, 692, 91, 1244, 15]

const afterFirstFailure = branch(left, { classified: true }, 541);
console.log(afterFirstFailure.trail(10).at(-1).tick); // 2520
```

### Inputs

`simulate(options = {})` produces one complete run. The interface turns the
outage on for its opening comparison. The API defaults preserve the original
[single-queue experiment](https://kotona.app/notes/what-keeps-moving-when-the-slide-changes/).

| Option       | Default | Meaning                                                             |
| ------------ | ------- | ------------------------------------------------------------------- |
| `rate`       | `90`    | 60, 90 or 120 evenly spaced A messages per second in [0, 10 s)      |
| `bad`        | `1`     | 1 makes every tenth A message permanently invalid. Use 0 for none.  |
| `limit`      | `3`     | 1, 2 or 3 attempts including the original                           |
| `outage`     | `false` | Otherwise valid A attempts finishing in [4 s, 6 s) fail transiently |
| `classified` | `false` | On a permanent failure, skip any remaining retries                  |
| `shared`     | `false` | Enable 30 valid B arrivals/s in [2 s, 8 s)                          |

Unknown options and unsupported control values throw. A always takes 50 ms
per attempt. B always takes 100 ms. Waiting work is FIFO within each lane.
Every dispatch gives the other lane the next turn if both are waiting.
A worker finishes its job before taking another. Tied completions precede
fresh arrivals, then returning retries. Ties within a class follow insertion
order. A precedes B on tied arrivals. Dispatch follows each event.

Known permanent failures take precedence over a simultaneous outage. Any
retry waits 500 ms after completion and rejoins the tail. No timeout,
preemption, jitter, expiry, duplication or redrive is simulated.

### Outputs

- `tried` counts all dispatched attempts. `finish` is the last completion in
  3,600 Hz ticks. `history` is the original list of tick and description
  pairs for #10.
- `samples[i]` observes all events through tick `i * 360`. Each row is
  `[arrived, waiting, busy, delayed, done, dead, ageMs, mask]`. The run
  covers at least 17 seconds and extends through the first sampling boundary
  at or after drain. `lanes.A` and `lanes.B` contain the same rows per lane.
  Age measures the original arrival of the head message, or zero when
  empty. The combined age uses the older of the two heads.
- Mask bits describe activity in the preceding 100 ms, including the sample
  instant and excluding the lower boundary. Arrival sets 1, dispatch 2,
  acknowledgement 4, dead letter 8 and delay or rejoin 16.
- `events` is the ordered immutable log. `trail(id)` selects events for a
  numeric A ID or a string B ID such as `"B1"`. An unknown ID returns an
  empty array. Fields are `tick`, `id`, `lane`, `kind`, `attempt`, `worker`
  and `reason`. The six kinds are `arrive`, `start`, `ack`, `delay`, `rejoin`
  and `dead`. Attempts count from zero before service. Worker IDs are 1–5
  or null. Failure reasons are `permanent` or `transient`, otherwise null.
- `stateAt(tick)` accepts a nonnegative safe integer. It returns fresh
  `{tick, row, lanes, workers, heads, tried}` values after all events through
  that tick. Workers list their message IDs, with null for idle workers.
  A backward seek rebuilds the projection from the log. Queries after drain
  retain terminal counts and the activity mask expires.
- `branch(parent, patch, tick = 0)` recomputes deterministically. Valid patches
  set `limit`, `classified` or `outage`. Prior changes strictly before the
  tick survive. Later changes are dropped. Scheduled retries remain due
  even when a lower limit starts. Decisions at the selected tick use the
  new policy. The run exposes `initialRules`, `changes` and final `rules`.
- `compare(left, right)` returns `first` and `sample`, the first differing
  log entries and sample rows respectively, each `{tick, index, left, right}`
  or null. This comparison aligns by sequence index. `delta` gives right
  minus left for attempts, finish ticks, done and dead.

## Repeat the checks

Use Node 24. From this directory run

```sh
node --test model.test.mjs sweep.test.mjs
node build.mjs
node browser.mjs
```

Only the browser check needs the repository's Playwright development
dependency. Use its installed Chromium or set `TEST_CHROME` to an existing
Chromium executable. The check serves the four source files in memory,
then tests the standalone file with networking disabled. Both versions
must pass playback, seek, policy, message lookup and reset checks. It
writes screenshots to the ignored `dist/` directory.

The original 18 controls share one digest across all 3,078 published samples,
histories, attempts and completion ticks. An independent ordered eligibility
calculation checks each completion in the four 90/s comparisons. For a single
FIFO with five equal-duration workers, completion i equals 180 ticks plus
the later of its eligibility and completion i−5. An additional sweep checks
the 144 combinations for FIFO order, exclusive service, timing, terminal
outcomes and per-frame conservation.

These tests exercise synthetic rules. To assess a production system, measure
per-attempt enqueue, start, completion and re-admission times, service
distributions, concurrency, error classification, redelivery and dependency
health. Validate against separate incidents and look for feedback between
load and recovery. The outage in this study follows a fixed external clock.

[Recovery time precision](RESOLUTION.md) compares adjacent decisions with
their sampled counts and measures the effect of saving a rounded branch
time. The exhaustive check is a separate command.
