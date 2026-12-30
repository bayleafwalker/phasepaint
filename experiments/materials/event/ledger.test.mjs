import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { compare, simulate } from "../queue/model.mjs";
import { buildCase, exampleCases, recompute } from "./cases.mjs";
import { openComparison } from "./comparison.mjs";
import { encodeEvents, openEvents } from "./ledger.mjs";

const fixtures = exampleCases();
const [ten, three] = fixtures.map(({ data }) => openComparison(data));

test("exact decision and first sampled difference for both one-tick pairs", () => {
  for (const [result, index, tick, kind, other, sampleMs] of [
    [ten, 37, 540, "dead", "delay", 200],
    [three, 1590, 19820, "ack", "dead", 5600],
  ]) {
    const { eventDifference, sampleDifference, focus, sides } = result;
    assert.equal(eventDifference.index, index);
    assert.equal(eventDifference.tick, tick);
    assert.equal(eventDifference.left.id, focus);
    assert.equal(eventDifference.right.id, focus);
    assert.equal(eventDifference.left.kind, kind);
    assert.equal(eventDifference.right.kind, other);
    assert.equal(sampleDifference.ms, sampleMs);
    const lastSample = sampleMs - 100;
    assert.deepEqual(sides[0].sampled.at(lastSample), sides[1].sampled.at(lastSample));
    assert.notDeepEqual(sides[0].sampled.at(sampleMs), sides[1].sampled.at(sampleMs));
    assert.deepEqual(sides[0].ledger.rowAt(tick, index), sides[1].ledger.rowAt(tick, index));
    assert.notDeepEqual(sides[0].ledger.rowAt(tick, index + 1), sides[1].ledger.rowAt(tick, index + 1));
  }
});

test("every event and reverse seeks agree with a newly computed history", () => {
  for (const { data, runs } of fixtures) {
    const result = openComparison(JSON.parse(JSON.stringify(data)));
    const first = compare(...runs);
    assert.deepEqual(result.eventDifference, first.first);
    assert.equal(result.sampleDifference.tick, first.sample.tick);
    for (const [i, side] of result.sides.entries()) {
      const { ledger, sampled } = side;
      const run = recompute(data.initial, side.edits);
      assert.equal(ledger.length, run.events.length);
      for (let index = ledger.length - 1; index >= 0; index--) {
        assert.deepEqual(ledger.eventAt(index), run.events[index]);
        const { tick } = ledger.eventAt(index);
        assert.ok(ledger.ordinalAt(tick) > index);
      }
      for (let ms = sampled.durationMs; ms >= 0; ms -= 100) {
        const tick = ms * 3600 / 1000;
        assert.deepEqual(ledger.rowAt(tick), run.stateAt(tick).row);
      }
      for (const tick of [0, 1, 359, 360, 19819, 19820, 19821, 61200])
        assert.deepEqual(ledger.rowAt(tick), run.stateAt(tick).row);
      assert.equal(ledger.attempts, run.tried);
      assert.equal(ledger.lastTick, run.finish);
    }
  }
});

test("metadata-only edit keeps both streams identical", () => {
  const { data } = buildCase(357, { outage: true }, [[], [
    { tick: 21561, patch: { outage: false } },
  ]]);
  const result = openComparison(data);
  assert.equal(result.eventDifference, null);
  assert.equal(result.sampleDifference, null);
  assert.deepEqual(data.branches[0].events, data.branches[1].events);
  assert.deepEqual(data.branches[0].samples, data.branches[1].samples);
  assert.equal(result.sides[0].policyAt(21561).outage, true);
  assert.equal(result.sides[1].policyAt(21561).outage, false);
});

test("seek distinguishes all six ordered events on a tick and supports two lanes", () => {
  const [a, b] = [18780, 18781].map(tick => [{ tick, patch: { outage: false } }]);
  const { data } = buildCase(239, { rate: 60, classified: true, outage: true }, [a, b]);
  const result = openComparison(data);
  const { ledger } = result.sides[1];
  const start = ledger.ordinalAt(18779);
  const end = ledger.ordinalAt(18780);
  assert.equal(end - start, 6);
  assert.deepEqual(Array.from({ length: 6 }, (_, index) => ledger.eventAt(start + index).kind),
    ["dead", "start", "delay", "start", "arrive", "rejoin"]);
  const prior = ledger.rowAt(18780, start);
  const after = ledger.rowAt(18780, end);
  assert.equal(ledger.rowAt(18780, start + 1)[5], prior[5] + 1);
  assert.notDeepEqual(prior, after);
  assert.throws(() => ledger.rowAt(18780, start - 1));
  assert.throws(() => ledger.rowAt(18779, end));
  const shared = simulate({ rate: 120, outage: true, shared: true });
  const twoLanes = openEvents(encodeEvents(shared.events), shared.initialRules, []);
  assert.deepEqual(twoLanes.rowAt(36100), shared.stateAt(36100).row);
  assert.deepEqual(twoLanes.trail("B1").map(({ index, ...event }) => event), shared.trail("B1"));
});

test("malformed packages and contradictory rows are rejected", () => {
  const clone = () => structuredClone(fixtures[0].data);
  assert.throws(() => openComparison({ ...clone(), tickHz: 1000 }), /Unsupported/);
  for (const size of [0, 7, 8, 101]) {
    const data = clone();
    data.branches[0].events = Buffer.from(fixtures[0].payloads[0].events.subarray(0, size)).toString("base64");
    assert.throws(() => openComparison(data));
  }
  const edit = clone();
  edit.branches[0].edits[0].tick++;
  assert.throws(() => openComparison(edit), /contradicts/);
  const sampled = clone();
  sampled.branches[0].samples = sampled.branches[1].samples;
  assert.throws(() => openComparison(sampled), /disagrees/);
  const worker = clone();
  const bytes = Buffer.from(worker.branches[0].events, "base64");
  bytes[23] = 0xff;
  worker.branches[0].events = bytes.toString("base64");
  assert.throws(() => openComparison(worker));
});

test("independent C99 MTS1 reader agrees with exact projection at all sample boundaries", () => {
  const dir = mkdtempSync(join(tmpdir(), "phasepaint-events-"));
  const exe = join(dir, "inspect");
  try {
    execFileSync(process.env.CC || "cc", ["-std=c99", "-O2", "-Wall", "-Wextra", "-Werror",
      fileURLToPath(new URL("../recording/inspect.c", import.meta.url)),
      fileURLToPath(new URL("../recording/samples.c", import.meta.url)), "-o", exe]);
    let rows = 0;
    for (const { data, payloads } of fixtures) {
      const result = openComparison(data);
      for (const [i, side] of result.sides.entries()) {
        const path = join(dir, "branch.mts");
        writeFileSync(path, payloads[i].samples);
        const times = Array.from({ length: side.sampled.count }, (_, index) => index * 100).reverse();
        const output = execFileSync(exe, [path, ...times.map(String)], { encoding: "utf8" });
        const native = output.trim().split("\n").map(row => row.split(" ").map(Number));
        assert.deepEqual(native, times.map(ms => side.ledger.rowAt(ms * 3600 / 1000)));
        rows += native.length;
      }
    }
    assert.equal(rows, 684);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
