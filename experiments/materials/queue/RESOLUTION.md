# A clock for the count, a clock for the decision

Letter 412 reaches a worker while the directory is offline. Let the
directory recover at tick 16,760 or one tick later. Both times display as
4.656 seconds. The five workers deliver 810 letters, set aside 90 and
finish at tick 36,140 in both runs. By those measures it hardly seems
worth storing a fraction of a millisecond.

The earlier recovery delivers #412 at tick 16,760. The later one delivers
it at 20,480. Its retry joins the same queue as the next arrivals.
**432 of the 900 letters finish later** in the second run. None finishes
earlier. The terminal outcome of every single letter is the same. The
number of attempts goes from 954 to 955. A presenter can see one more
letter on delay at 4.7 seconds. To explain why, the reader needs the event.

## Which instants matter?

Use the [queue model](model.mjs) with ten seconds of arrivals, five
workers, 50 ms service and a 500 ms wait between attempts. Every tenth
address is permanently invalid and classified on the first attempt.
Other letters may try three times. The outage begins at 4 s and ends at
6 s unless a branch restores the directory earlier. Recovery applies
before any completions at that tick. A tick is 1/3,600 of a second.

At each distinct parent completion time t in [4 s, 6 s), compare recovery
at t with recovery at t + 1 tick. Count all completions at the same tick
as a single branch point. At 60/s there are 58 pairs of simultaneous
completions. Of those, 53 affect both workers. At 90/s and 120/s the
completion times in the window are all distinct.

| Arrivals/s | Completions | Distinct times | History differs | Of those, same displayed ms | Final counts differ | Of those, same displayed ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 60 | 178 | 120 | 115 | 78 | 25 | 19 |
| 90 | 194 | 194 | 181 | 168 | 13 | 13 |
| 120 | 200 | 200 | 182 | 119 | 0 | 0 |
| Total | 572 | 514 | 478 | 365 | 38 | 32 |

The remaining 36 branch points only involve permanent errors. The
directory's availability cannot change those decisions. At 120/s no
transient third attempts finish inside the outage. Every affected letter
can still try again. This explains the zero in the last two columns under
this particular load and deadline.

Of the 478 changed histories, 440 finish with the same delivered and dead
counts. In 145 of those, the exact drain tick is also unchanged. In every
changed history, the first different 100 ms sample occurs
on the first boundary at or after t. Its lag ranges from zero to 340 ticks
(94.444 ms). The six visible counters and the eight recorded columns agree
on this first difference. A delayed retry takes 500 ms to rejoin, so the
first sample always has a chance to see it here. A shorter wait or
different workload would need its own check.

### A reader needs the order inside a tick

At 60/s, recover at tick 18,780 or 18,781. In both runs six events occur
at 18,780. In the first, worker 2 delivers #239 and starts #241. Worker 5
delivers #306 and starts #308. Then #314 arrives and #247 returns from
delay. In the second, #239 dies on its last attempt and #306 goes on
delay. The two starts still separate the other events in the same order.
A reader keyed only by time would have six possible cursor positions.
Use the sequence index as well when stepping through individual decisions.

## What happens if an editor saves the displayed time?

Move the recovery pin alone. Preserve the original precision of every
other event. For **every** one of the 7,200 possible recovery ticks per
rate, round to the nearest grid point and then back to the nearest tick.
Halfway cases round towards later times. Compare the resulting history
and final dead count with those at the original tick.

| Grid | Changed histories at 60/s | At 90/s | At 120/s | Changed histories out of 21,600 | Changed final counts out of 21,600 | Largest change in dead count |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 ms | 78 | 232 | 119 | 429 | 37 | 1 |
| 10 ms | 1,121 | 1,825 | 1,618 | 4,564 | 390 | 1 |
| 100 ms | 5,880 | 6,240 | 6,000 | 18,120 | 3,161 | 2 |

The first table counts pairs chosen at worker completions. The second
counts individual pins, including instants between completions. Several
pins can round across the same decision. These are exhaustive counts for
three deterministic fixtures. They do not estimate how frequently people
choose those times or how a production broker behaves.

For an editable recording, store the tick and clock rate, preserve event
order at ties and state whether the policy applies before or after a
completion. The slider can still show tenths of a second. A user who
reopens a branch and changes a label should never move its recovery time.

## Reproduce

From `experiments/materials`, with Node 24, run

```sh
node queue/resolution.mjs
node queue/resolution.mjs --json > /tmp/phasepaint-resolution.json
node --test queue/resolution.test.mjs queue/branch-time.test.mjs
node queue/resolution-check.mjs
```

[The sweep](resolution.mjs) groups parent completions. Until recovery,
the child shares the parent's history. The directory can first affect a
completion of a valid letter. Between these boundaries, every completion
sees the same effective policy. The sweep counts crossed boundaries and
accumulates measured changes in the final dead count.

[The longer control](resolution-check.mjs) regenerates a full branch at
each of 21,600 instants plus one endpoint per rate. It compares all event
fields on adjacent runs directly, counts terminal failures from the ledger
and checks the rounding grids with integer arithmetic. It also recomputes
completion order with a second scheduler. Take the earlier of the next
arrival and the next retry, preferring a fresh arrival on a tie. Give
the job 180 ticks of service after both that instant and the completion
five places earlier. Check each resulting letter, attempt, timestamp,
outcome and reason against the worker ledger. That shortcut relies on
equal service times, a fixed retry delay and a single FIFO. The control
does not check the identity of the worker assigned to a job.

Across 21,603 full replays the second scheduler matched all 21,233,470
completions. All three rounding grids agreed with the shorter sweep.
The sweep runs outside the presentation. It adds no playback dependencies.
