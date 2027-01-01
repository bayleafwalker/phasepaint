import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeEvents, openEvents } from "./ledger.mjs";
import { exampleCases, recompute } from "./cases.mjs";
import { sameEvents, simulatePolicy } from "./policy-oracle.mjs";

test("independent policy oracle matches all exact #10 and #357 histories", () => {
  for (const { data, runs } of exampleCases()) {
    for (const [index, run] of runs.entries()) {
      const events = simulatePolicy(data.initial, data.branches[index].edits);
      assert.equal(events.length, run.events.length,
        `event count mismatch for #${data.focus}, branch ${index + 1}`);
      assert.ok(sameEvents(events, run.events),
        `event projection mismatch for #${data.focus}, branch ${index + 1}`);
    }
  }
  console.log("Independent policy oracle matched four exact queue histories.");
});

const shared = { rate: 120, bad: 1, limit: 3, outage: true, classified: false, shared: true };

function checkHistory(initial, edits) {
  const oracle = simulatePolicy(initial, edits);
  const run = recompute(initial, edits);
  const context = JSON.stringify({ initial, edits });
  assert.equal(oracle.length, run.events.length, context);
  const ledger = openEvents(encodeEvents(run.events), initial, edits);
  for (const [i, expected] of oracle.entries()) {
    assert.deepEqual(run.events[i], expected, context + " event " + i);
    assert.deepEqual(ledger.eventAt(i), expected, context + " MEV1 event " + i);
  }
  return oracle;
}

function* sharedSettings() {
  for (const rate of [60, 90, 120])
    for (const bad of [0, 1])
      for (const limit of [1, 2, 3])
        for (const outage of [false, true])
          for (const classified of [false, true])
            yield { rate, bad, limit, outage, classified, shared: true };
}

test("all shared-pool settings agree at every decision, including MEV1 replay", () => {
  let total = 0;
  for (const initial of sharedSettings()) total += checkHistory(initial, []).length;
  console.log("72 shared-pool histories,", total, "ordered events");
});

test("live edits before, on and after a shared-worker decision agree with independent replay", () => {
  let total = 0, changed = 0, hidden = 0;
  const delivered = events => events.filter(e => e.kind === "ack").length;
  for (const initial of sharedSettings()) {
    // At 4 s toggle the outage, then classification and attempt limit.
    // Restore the original settings in two steps. Shift all five together.
    const patches = [
      { outage: !initial.outage },
      { classified: !initial.classified },
      { limit: initial.limit % 3 + 1 },
      { outage: initial.outage },
      { classified: initial.classified, limit: initial.limit },
    ];
    const [before, exact, after] = [-1, 0, 1].map(offset => {
      const edits = patches.map((patch, i) => ({ tick: 14400 + 1800 * i + offset, patch }));
      const events = checkHistory(initial, edits);
      total += events.length;
      return events;
    });
    // There is no intervening arrival, return or completion one tick before
    // a decision. A change one tick after can miss the decision entirely.
    assert.ok(sameEvents(before, exact), JSON.stringify(initial));
    if (sameEvents(exact, after)) continue;
    changed++;
    if (exact.at(-1).tick === after.at(-1).tick && delivered(exact) === delivered(after)) hidden++;
  }
  assert.deepEqual({ total, changed, hidden }, { total: 730212, changed: 44, hidden: 29 });
  console.log("216 edited histories,", total, "ordered events,", changed, "of 72 changed one tick later,", hidden, "with identical totals and finish");
});

test("shared workers preserve committed retries across classification, recovery and limit changes", () => {
  const histories = [14520, 14521].map(tick => checkHistory(shared, [
    { tick, patch: { classified: true } },
    { tick: 14522, patch: { limit: 1 } },
    { tick: 16260, patch: { outage: false } },
  ]));
  const [early, late] = histories;
  const decision = events => events.find(e => e.id === 260 && e.tick === 14520);
  assert.equal(decision(early).kind, "dead");
  assert.equal(decision(late).kind, "delay");
  assert.equal(decision(late).reason, "permanent");
  assert.ok(late.some(e => e.id === 260 && e.tick === 16320 && e.kind === "rejoin"));
  assert.ok(early.some(e => e.id === 259 && e.tick === 16260 && e.kind === "rejoin"));
  assert.equal(early.find(e => e.id === "B58" && e.tick === 14430).kind, "ack");
});

test("contention distinguishes a wrong turn or tied arrival order even if totals agree", () => {
  const expected = simulatePolicy(shared);
  const at = tick => expected.filter(e => e.tick === tick).map(e => [e.kind, e.id]);
  assert.deepEqual(at(7200), [
    ["ack", 185], ["start", 189], ["arrive", 241], ["arrive", "B1"], ["rejoin", 140],
  ]);
  assert.deepEqual(at(7230), [["ack", 186], ["start", "B1"], ["arrive", 242]]);
  const swapped = [...expected];
  const i = swapped.findIndex(e => e.id === "B1" && e.kind === "arrive");
  [swapped[i - 1], swapped[i]] = [swapped[i], swapped[i - 1]];
  // Same tick, distinct lanes. The format and both lane FIFOs are still valid.
  openEvents(encodeEvents(swapped), shared, []);
  assert.equal(sameEvents(expected, swapped), false);
  const wrongTurn = expected.map(e => e.tick === 7230 && e.kind === "start"
    ? { ...e, id: 190, lane: "A" } : e);
  assert.equal(sameEvents(expected, wrongTurn), false);
});
