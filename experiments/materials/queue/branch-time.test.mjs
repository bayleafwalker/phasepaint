import assert from "node:assert/strict";
import test from "node:test";
import { read, record } from "../recording/trace.mjs";
import { branch, simulate, TICKS_PER_SECOND } from "./model.mjs";

const outage = simulate({ outage: true });
const ms = (tick) => Math.round((tick * 1000) / TICKS_PER_SECOND);
const encode = (run) =>
  record(run.samples.length, 8, 100, (i) => run.samples[i]);

// Inspect decoded MTS1 rows independently of the model's comparison helper.
function firstChange(left, right, tick, rounded, firstMs) {
  assert.equal(ms(tick), rounded);
  assert.equal(ms(tick + 1), rounded);
  const a = read(encode(left)),
    b = read(encode(right));
  assert.deepEqual(a.at(rounded), b.at(rounded));
  for (let t = 0; t < firstMs; t += 100) assert.deepEqual(a.at(t), b.at(t));
  assert.deepEqual(a.at(firstMs - 1), b.at(firstMs - 1));
  assert.notDeepEqual(a.at(firstMs), b.at(firstMs));
  return [a.at(firstMs), b.at(firstMs)];
}

test("classifying at tick 541 preserves the retry committed for #10 at tick 540", () => {
  const early = branch(outage, { classified: true }, 540);
  const late = branch(outage, { classified: true }, 541);
  const decisions = (run) =>
    run
      .trail(10)
      .filter((e) => e.reason)
      .map((e) => [e.tick, e.kind]);
  assert.deepEqual(decisions(early), [[540, "dead"]]);
  assert.deepEqual(decisions(late), [
    [540, "delay"],
    [2520, "dead"],
  ]);
  assert.equal(late.tried, early.tried + 1);
  const rows = firstChange(early, late, 540, 150, 200);
  assert.deepEqual(
    rows.map((row) => [row[3], row[5]]),
    [
      [0, 1],
      [1, 0],
    ],
  );
});

test("one event changes for #357 although both recovery ticks display as 5506 ms", () => {
  const parent = branch(outage, { classified: true });
  const early = branch(parent, { outage: false }, 19820);
  const late = branch(parent, { outage: false }, 19821);
  const ack = early.trail(357).at(-1),
    dead = late.trail(357).at(-1);
  assert.deepEqual(
    [ack.tick, ack.attempt, ack.kind, ack.reason],
    [19820, 3, "ack", null],
  );
  assert.deepEqual(dead, { ...ack, kind: "dead", reason: "transient" });
  const index = early.events.indexOf(ack);
  assert.deepEqual(early.events.toSpliced(index, 1, dead), late.events);
  const rows = firstChange(early, late, 19820, 5506, 5600);
  assert.deepEqual(
    rows.map((row) => row.slice(4, 6)),
    [
      [330, 46],
      [329, 47],
    ],
  );
});

test("a policy change after the last transient failure leaves identical MTS1 bytes", () => {
  assert.equal(
    outage.events.findLast((e) => e.reason === "transient").tick,
    21560,
  );
  const edited = branch(outage, { outage: false }, 21561);
  assert.deepEqual(edited.changes, [
    { tick: 21561, rules: { ...outage.rules, outage: false } },
  ]);
  assert.deepEqual(edited.events, outage.events);
  assert.deepEqual(encode(edited), encode(outage));
});
