import assert from "node:assert/strict";
import { test } from "node:test";
import { exampleCases } from "./cases.mjs";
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
