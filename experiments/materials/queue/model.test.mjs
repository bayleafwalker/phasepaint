import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { simulate, compare, branch } from "./model.mjs";

// A fixed published baseline. Hash all sample fields, timestamps and witness
// text in a declared order. No published source tree is required to run this.
test("all 18 original controls reproduce the published 3,078 frames and histories", () => {
  const results = [];
  for (const rate of [60, 90, 120])
    for (const bad of [0, 1])
      for (const limit of [1, 2, 3]) {
        const query = { rate, bad, limit };
        const { samples, history, tried, finish } = simulate(query);
        assert.equal(samples.length, 171);
        results.push([query, samples, history, tried, finish]);
      }
  assert.equal(
    createHash("sha256").update(JSON.stringify(results)).digest("hex"),
    "13591abe7ba527749edbc32277c1d90a2aa7a6a7d412c9eb61e69f4273faeeaa",
  );
  assert.deepEqual(simulate().samples[100], [900, 57, 5, 8, 764, 66, 533, 23]);
});

// Independent calculation for five identical servers and ONE queue.
// No calendar, simulation loop, state counters, worker IDs or shared code.
// Ordered eligibility + constant service means completion i can be computed
// directly from completion i-5. Outage is optional. Only final attempt
// records are compared, independently of event interleaving within a tick.
function recurrence(classify, outage) {
  const fresh = Array.from({ length: 900 }, (_, i) => ({
    id: i + 1,
    ready: i * 40,
    n: 1,
  }));
  const again = [],
    results = [];
  while (fresh.length || again.length) {
    const { id, ready, n } =
      !again.length || (fresh.length && fresh[0].ready <= again[0].ready)
        ? fresh.shift()
        : again.shift();
    const completion = Math.max(ready, results.at(-5)?.tick ?? 0) + 180;
    const permanent = id % 10 === 0;
    const unavailable = outage && completion >= 14400 && completion < 21600;
    let kind = "ack";
    if (permanent || unavailable) {
      kind = n === 3 || (classify && permanent) ? "dead" : "delay";
      if (kind === "delay")
        again.push({ id, ready: completion + 1800, n: n + 1 });
    }
    results.push({ id, tick: completion, kind });
  }
  return results;
}

test("classifying poison saves work but costs 13 successes in the four-to-six second outage", () => {
  for (const outage of [false, true]) {
    const baseline = simulate({ outage });
    const classified = branch(baseline, { classified: true });
    for (const run of [baseline, classified]) {
      const completions = run.events
        .filter((e) => ["ack", "dead", "delay"].includes(e.kind))
        .map(({ id, tick, kind }) => ({ id, tick, kind }));
      assert.deepEqual(completions, recurrence(run.rules.classified, outage));
    }
    const { first, sample, delta } = compare(baseline, classified);
    assert.equal(first.tick, 540);
    assert.equal(first.left.id, 10);
    assert.equal(first.left.kind, "delay");
    assert.equal(first.right.kind, "dead");
    assert.equal(sample.tick, 720);
    assert.deepEqual(
      delta,
      outage
        ? { attempts: -176, finish: -6740, done: -13, dead: 13 }
        : { attempts: -180, finish: -6040, done: 0, dead: 0 },
    );
    if (outage) {
      const witness = (run) =>
        run
          .trail(357)
          .filter((e) => ["ack", "dead", "delay"].includes(e.kind))
          .map((e) => [e.tick, e.kind]);
      assert.deepEqual(witness(baseline), [
        [15120, "delay"],
        [18540, "delay"],
        [24800, "ack"],
      ]);
      assert.deepEqual(witness(classified), [
        [14420, "delay"],
        [16400, "delay"],
        [19820, "dead"],
      ]);
      assert.equal(classified.trail(372).at(-1).kind, "ack");
      assert.equal(classified.trail(372).at(-1).tick, 21660);
    }
  }
});

test("outage tests the completion tick, includes 4 s, excludes 6 s", () => {
  const trace = simulate({ rate: 60, bad: 0, outage: true });
  assert.equal(trace.trail(238)[2].tick, 14400);
  assert.equal(trace.trail(238)[2].kind, "delay");
  assert.equal(trace.trail(262).at(-1).tick, 21600);
  assert.equal(trace.trail(262).at(-1).kind, "ack");
});

test("a branch does not rewrite a prior decision or cancel an outstanding retry", () => {
  const original = simulate({ outage: true });
  const before = branch(original, { classified: true }, 540);
  const after = branch(original, { classified: true }, 541);
  assert.equal(before.trail(10).at(-1).tick, 540);
  assert.equal(after.trail(10)[2].kind, "delay");
  assert.equal(after.trail(10).at(-1).tick, 2520);
  assert.deepEqual(
    after.events.filter((e) => e.tick < 541),
    original.events.filter((e) => e.tick < 541),
  );
  const later = branch(after, { outage: false }, 13000);
  assert.equal(later.trail(10).at(-1).tick, 2520);
  assert.ok(!later.events.some((e) => e.reason === "transient"));
  assert.equal(compare(original, simulate({ outage: true })).first, null);
  assert.equal(
    compare(original, branch(later, { classified: false }, 500)).first,
    null,
  );
});

test("both queues compete for five nonpreemptive slots", () => {
  const alone = simulate({ rate: 120, bad: 0 });
  const shared = simulate({ rate: 120, bad: 0, shared: true });
  assert.equal(compare(alone, shared).first.tick, 7200);
  assert.equal(shared.trail("B1")[0].tick, 7200);
  assert.equal(shared.trail("B1")[1].tick, 7230);
  assert.ok(shared.lanes.A[70][1] > alone.lanes.A[70][1]);
  assert.ok(shared.lanes.B[70][1] > 0);
  assert.equal(shared.lanes.B.at(-1)[4], 180);
  assert.equal(shared.lanes.A.at(-1)[4], 1200);
  // A misleading overlay of two independently simulated queues would still
  // drain every A message at its original time. Disprove that explicitly.
  assert.ok(shared.trail(1200).at(-1).tick > alone.trail(1200).at(-1).tick);
  const served = shared.events.filter(
    (e) => e.kind === "start" && e.tick > 7200 && e.tick < 28000,
  );
  assert.ok(
    served.some((e) => e.lane === "A") && served.some((e) => e.lane === "B"),
  );
});

test("all 144 configurations conserve work, per-message order and worker ownership", () => {
  let count = 0;
  for (const rate of [60, 90, 120])
    for (const bad of [0, 1])
      for (const limit of [1, 2, 3])
        for (const shared of [false, true])
          for (const outage of [false, true])
            for (const classified of [false, true]) {
              const run = simulate({
                rate,
                bad,
                limit,
                shared,
                outage,
                classified,
              });
              const owners = new Map(),
                latest = new Map(),
                waiting = { A: [], B: [] };
              let now = 0,
                attempts = 0,
                next = "A";
              for (const e of run.events) {
                assert.ok(e.tick >= now);
                now = e.tick;
                const prev = latest.get(e.id);
                if (e.kind === "arrive" || e.kind === "rejoin") {
                  if (e.kind === "arrive") assert.equal(prev, undefined);
                  else {
                    assert.equal(prev.kind, "delay");
                    assert.equal(e.tick - prev.tick, 1800);
                  }
                  waiting[e.lane].push(e.id);
                } else if (e.kind === "start") {
                  assert.ok(
                    e.worker >= 1 && e.worker <= 5 && !owners.has(e.worker),
                  );
                  assert.ok(["arrive", "rejoin"].includes(prev.kind));
                  if (waiting.A.length && waiting.B.length)
                    assert.equal(e.lane, next);
                  next = e.lane === "A" ? "B" : "A";
                  assert.equal(waiting[e.lane].shift(), e.id);
                  assert.equal(e.attempt, prev.attempt + 1);
                  assert.ok(e.attempt <= limit);
                  owners.set(e.worker, e.id);
                  attempts++;
                } else {
                  assert.equal(owners.get(e.worker), e.id);
                  owners.delete(e.worker);
                  assert.equal(prev.kind, "start");
                  assert.equal(e.tick - prev.tick, e.lane === "A" ? 180 : 360);
                  if (e.lane === "B") assert.equal(e.kind, "ack");
                  if (e.reason === "permanent" && classified)
                    assert.equal(e.kind, "dead");
                }
                latest.set(e.id, e);
              }
              assert.equal(run.finish, now);
              assert.equal(run.tried, attempts);
              assert.equal(owners.size, 0);
              assert.equal(latest.size, rate * 10 + (shared ? 180 : 0));
              for (const final of latest.values())
                assert.ok(["ack", "dead"].includes(final.kind));
              for (const [index, row] of run.samples.entries()) {
                assert.equal(
                  row[0],
                  row[1] + row[2] + row[3] + row[4] + row[5],
                );
                assert.ok(row[2] <= 5 && (!row[1] || row[2] === 5));
                assert.equal(
                  run.lanes.A[index][2] + run.lanes.B[index][2],
                  row[2],
                );
              }
              count++;
            }
  assert.equal(count, 144);
});

test("inspectors own local time and never share mutable state", () => {
  const run = simulate({ shared: true, outage: true });
  const other = simulate();
  const early = run.stateAt(539);
  assert.equal(run.stateAt(540).row[3], 1);
  assert.deepEqual(other.stateAt(36000).row, other.samples[100]);
  const late = run.stateAt(30000);
  late.workers.fill("invalid");
  late.row.fill(0);
  assert.deepEqual(run.stateAt(539), early);
  assert.ok(!run.stateAt(30000).workers.includes("invalid"));
  for (const index of [1, 50, 100, 0, 80, 170, 54]) {
    assert.deepEqual(run.stateAt(index * 360).row, run.samples[index]);
  }
  assert.equal(run.stateAt(run.finish + 360).row[7], 0);
  assert.deepEqual(run.trail("B999"), []);
  assert.throws(() => {
    run.trail(10)[0].tick = 120;
  }, TypeError);
});

test("refuse undeclared options, malformed times and retroactive load changes", () => {
  for (const invalid of [
    { rate: 75 },
    { bad: true },
    { limit: 4 },
    { outage: 1 },
    { shared: "yes" },
    { classifed: true },
  ])
    assert.throws(() => simulate(invalid), RangeError);
  const run = simulate();
  for (const tick of [-1, 0.3, NaN, Infinity])
    assert.throws(() => run.stateAt(tick), RangeError);
  assert.throws(() => branch(run, { rate: 120 }, 540), RangeError);
  assert.throws(() => branch(run, { limit: 2 }, run.finish + 1), RangeError);
});
