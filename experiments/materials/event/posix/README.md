# Which letter went first?

Open the [two runs](https://kotona.app/which-letter/#first). Look at the
letter in the left window of each belt. In the first run a worker picked
up B1. In the second, a worker picked up B8. The saved counters for those
two runs are **identical, down to the last byte**.

## What did we measure?

[This C recorder](counter.c) puts ten letters on queue A and eight on
queue B. Five threads share the work. The recorder opens each Linux POSIX
message queue with exclusive creation, mode 0600, then [unlinks its
name](https://man7.org/linux/man-pages/man3/mq_unlink.3.html) before
starting the workers. No external service or customer data is involved.

A mutex protects choices and the log. The application tries to alternate
the two lanes, starting with A. It takes from the remaining lane when the
other is empty. The kernel selects the next message in each lane. The
[message priority rule](https://man7.org/linux/man-pages/man3/mq_send.3.html)
lets one message overtake the others. Workers release the lock for at least
50 ms of service on A or 100 ms on B. The initial ten-second hold gives
the drawing desk a familiar opening view.

| Saved run | A10 address check | B8 priority | First B | Claims | Final record in elapsed ns |
| --- | --- | --- | --- | ---: | ---: |
| [Before](proof/early.tsv) | Before deciding on a retry | Ordinary | B1 | 18 | 10,300,282,084 |
| [Priority](proof/priority.tsv) | Before deciding on a retry | Raised | B8 | 18 | 10,300,272,341 |
| [After](proof/late.tsv) | After committing a retry | Ordinary | B1 | 19 | 10,865,933,529 |

Each row in the logs contains elapsed monotonic nanoseconds, action, signed
letter number, worker and attempt. A positive letter number belongs to A,
a negative one to B. The two control actions carry zeroes. Timestamps mark
the application’s observations under the lock. Preserve line order at a tie.

## A change the counts missed

In the first two runs, the first pickup from B occurs at record **21**.
The times are 10,000,097,374 ns and 10,000,082,011 ns. Comparing
identities at this decision finds the priority change. The independent
[replay](replay.mjs) rejects the second run under ordinary FIFO and accepts
it with the raised priority. The kernel followed the requested rule.

We sampled both runs at 100 ms intervals from 0 to 17 seconds, extending
their final states after the last event. All 171 rows agreed across
arrivals, waiting, busy workers, delayed, delivered, dead letters, oldest
lane-head age in milliseconds and activity bits. With the same name and
opening time the two files each measured 1,353 bytes and compared equal.
The existing `fifo-v1` reader checks the counter schema. It cannot certify
a dispatch policy. A new recording can have different timing and counts.

[The evening post](../../../../present/stage/counter/) takes the pickup
order from those two logs. It plays one pickup at a time for readability.
The original event times stay in the logs.

## A change the rack missed

Only A10 has an invalid address. Compare **Before** with **After**.
In After, a worker committed the retry at 10,315,803,132 ns. The rule
changed 190 ns later. The same letter returned to the queue at
10,815,864,359 ns. Worker 3 took it **12,990 ns** later. No 100 ms
sample caught the letter waiting again.

| At 10.4 seconds | Waiting | Busy | Delayed | Delivered | Set aside |
| --- | ---: | ---: | ---: | ---: | ---: |
| Before | 0 | 0 | 0 | 17 | 1 |
| After | 0 | 0 | 1 | 17 | 0 |

At 10.9 seconds the counts agree. Our [test](replay.test.mjs) checks
the sequence of actions and attempts for A10 against the
[shared-worker model](../../queue/model.mjs), changing the rule at ticks
540 and 541. The model and these runs have different arrival processes
and clocks. Even at 10.1 seconds, before the rule change, the runs had
10 and 11 waiting. Scheduling alone can change an observation. These
three recordings cannot estimate a production latency penalty.

## Try both readings offline

1. Open [Closing time](examples/Closing-time.phasepaint.json) in the
   [Harbour editor](https://github.com/bayleafwalker/phasepaint/releases/tag/present-harbour-2027-01-01).
   The middle two slides use different recordings and show identical racks.
2. Open the sorting-office drawing in the
   [queue kit](https://github.com/bayleafwalker/phasepaint/releases/tag/editions-2027-01-01).
   Select **Try again** and load [Before](examples/Before.queue.json),
   then [After](examples/After.queue.json). At 10.4 seconds watch the
   **Wait** and **Review** objects. Rename **Wait** to **Due back** and
   reopen the saved drawing with the other recording.
3. [The browser exercise](author.mjs) follows those steps. It checks all
   six signals at all 171 samples in three passes. It also revises and
   reopens the presentation offline and checks the change at 10.1 seconds.

## Repeat the experiment

Run here with Node 24. The saved observations are sufficient for the tests.
The live trial also needs a Linux C compiler, POSIX queues with capacity
ten and five threads. Use fresh paths to keep new readings separate.

```sh
node --test replay.test.mjs
node study.mjs
node author.mjs /path/to/harbour /path/to/Phasepaint-queue-kit /existing/output
out=$(mktemp -d)
cc -std=c99 -O2 -Wall -Wextra -Werror -pedantic counter.c -pthread -lrt -o "$out/counter"
node live.mjs "$out/counter" 10
for mode in early late priority
do
  "$out/counter" "$mode" --hold > "$out/$mode.tsv"
done
```

Ten fresh trials per policy passed the order, minimum time, worker,
ownership and conservation checks with the initial hold omitted. Each
priority run also failed the ordinary FIFO expectation at record 21.
The tests deliberately reject a one-nanosecond early retry, swapped tied
decisions and a change deferred to the second attempt. Further work
includes delivery across processes, worker loss, persistence, real broker
acknowledgements and a repeat on a different operating system.
