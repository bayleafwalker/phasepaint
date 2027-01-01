# One tick later

Inspect two policy changes made one tick apart. The reader keeps the event
order within a tick, the eight sampled counters, and the input to the
deterministic scheduler together in a downloadable package.

Use Node 24 from `experiments/materials`.

```sh
node event/build.mjs
node event/verify.mjs event/dist/letter-10.queue-comparison.json event/dist/letter-357.queue-comparison.json
node --test event/ledger.test.mjs
node --test event/mev1.test.mjs
node --test event/policy-oracle.test.mjs
TEST_CHROME=/path/to/chromium node event/browser.mjs
node event/bench.mjs
```

Open `event/dist/One-tick-later.html` directly. Select a letter and use
**Previous** and **Next** to step event-by-event, or enter an exact tick.
The first action pauses within a tick when several records have the same
time. The second includes every record at that tick. The table shows both
the exact state and the last 100 ms sample for each branch. The expanded
letter histories link to the corresponding event numbers.

**Save comparison JSON** exports the selected pair. Reopen it with the file
picker in the same offline HTML. The Node verification command accepts the
same export and recomputes both branches. Rejected files leave the open
comparison intact.

| Letter | Policy edit ticks | First differing event | First differing MTS1 sample |
|---|---|---|---|
| #10 | 540 / 541 | No. 38 at tick 540. The first attempt sends an invalid address to the dead-letter queue on the earlier branch and retries it on the later branch | 200 ms. Delay/dead 0/1 vs. 1/0 |
| #357 | 19,820 / 19,821 | No. 1,591 at tick 19,820. The third attempt succeeds on the earlier recovery and goes to the dead-letter queue on the later recovery | 5,600 ms. Delivered/dead 330/46 vs. 329/47 |

Both tick pairs display identically when rounded to the nearest millisecond.
The sample follows the exact difference by 50 ms for #10 and 94.444 ms for
#357. A separate control turns the outage off at tick 21,561 after its last
affected completion. The policy edit persists even when both streams are
byte-for-byte identical. The simultaneous-completion fixture checks ordinal
seeks where six events share tick 18,780.

## Representation costs

Figures below use the early branch of each pair. The recipe is JSON containing
the initial rules, edit tick and v1 scheduler reference. The event and sample
columns count only the binary payload.

| Letter | Sampled raw / gzip | Exact raw / gzip | Recipe raw / gzip |
|---|---:|---:|---:|
| #10 | 2,335 / 1,314 B | 25,640 / 13,433 B | 188 / 157 B |
| #357 | 2,262 / 1,268 B | 24,848 / 12,837 B | 186 / 157 B |

The recipe also needs the 10,342 B scheduler module (3,699 B gzip), shared
across cases. The benchmark measures open and 128 arbitrary seeks after
warm-up. The exact reader does a forward indexing pass at open so individual
seeks need only a binary search and a small activity window. The current
recomputed history walks its projection again after backwards seeks.
These timings include Node reader work without page rendering or transfer.
Rerun the benchmark on the target machine before making a latency claim.

Native C99 and the exact JavaScript projection agree on every 100 ms row
across the four histories, 684 rows and 5,472 values. The test exercises the
existing C MTS1 reader and introduces no native event decoder. Chromium 158
opens the HTML with networking disabled and exercises selection, keyboard
seeking, save/reopen and malformed input. It requests one local document.

`mev1.c` is an independent bounded wire reader. It does not import the
JavaScript scheduler or validate policy semantics. `mev1.test.mjs` compiles
it with the host C99 compiler, feeds all four exact MEV1 streams, compares
event counts, ticks, IDs and kind totals, then rejects bad magic and a
truncated record. This is a format-level cross-check, not an independent
queue simulation.

## Independent policy replay

The [Linux two-queue experiment](posix/) records five concurrent workers.
Changing a single priority reordered eight pickups. In the saved pair, all
171 sampled rows stayed identical. [Step through the pickups](https://kotona.app/which-letter/).

The Node verifier checks every decoded event against [a separate scheduler](policy-oracle.mjs)
before rebuilding the two byte streams with the queue model. The independent
scheduler keeps a sorted agenda and a single waiting list. It selects the
oldest job from the lane that did not just run, falling back to the head
when only one lane has work. It imports neither the model nor the ledger.

Run `node --test event/policy-oracle.test.mjs` from `experiments/materials`.
Alongside #10 and #357, the test covers all 72 static combinations with
shared workers (243,492 ordered events) and two histories with three live
edits each. At 120 A arrivals/s, classifying at tick 14,520 sends #260
directly to dead letter. At 14,521 its delay is already committed and it
rejoins at 16,320 despite a subsequent reduction to one attempt. The test
also swaps two same-tick arrivals across lanes. The stream still passes
both FIFO checks, but independent replay detects the wrong order.

The [live-edit grid](policy-oracle.test.mjs) covers another 216 histories
and 730,212 ordered events. For each of the 72 shared-worker settings,
toggle the outage at 4 s, toggle classification at 4.5 s, cycle the
attempt limit at 5 s, restore the original outage setting at 5.5 s
and restore classification and the original attempt limit at 6 s.
Move all five edits together by one tick before or after their target.
The early and exact schedules always agreed. Moving the edits one
tick later changed 44 histories. In 29 of those, the delivery totals
and the final tick still matched. Changing the independent scheduler to
apply edits strictly after a tied decision fails at event index 819
in the first setting.

[Inspect all 780 letters](https://bayleafwalker.github.io/phasepaint/present/tick.html)
in one such pair. The initial setting was 60 letters per second in A,
every tenth address invalid, classification enabled, two attempts, an
outage and shared workers. B contributed another 180 letters. At tick
14,400, letter 201 succeeded in the first run and entered retry delay in
the second. It succeeded at 30,180 in that run. Letter 261 finished 9,360
ticks sooner. Overall 207 deliveries and 13 dead letters finished later,
one delivery earlier and 559 letters at the same tick. The two runs made
804 and 805 attempts. Both delivered 720, set 60 aside and ended at tick
38,460. No individual letter changed its final outcome.

These checks cover the documented deterministic queue model. They do
not establish how a deployed broker handles faults or concurrent arrivals.

See the [file format](FORMAT.md) for the event layout and validity checks.
