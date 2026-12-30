import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { record } from "../recording/trace.mjs";
import { simulatePolicy, sameEvents } from "./policy-oracle.mjs";
import { recompute } from "./cases.mjs";
import { openComparison } from "./comparison.mjs";
import { encodeEvents, SIGNALS, STEP_MS } from "./ledger.mjs";

const paths = process.argv.slice(2);
if (paths.length === 0) {
  console.error("Usage: node event/verify.mjs FILE.queue-comparison.json [...]");
  process.exit(2);
}
for (const path of paths) {
  if (statSync(path).size > 1048576) throw Error("File exceeds one MiB");
  const data = JSON.parse(readFileSync(path, "utf8"));
  const result = openComparison(data);
  for (const [i, side] of result.sides.entries()) {
    const stored = data.branches[i];
    const recorded = Array.from({ length: side.ledger.length }, (_, n) => side.ledger.eventAt(n));
    assert.ok(sameEvents(simulatePolicy(data.initial, side.edits), recorded),
      "Independent policy replay disagrees for branch " + (i + 1));
    const run = recompute(data.initial, side.edits);
    const comparedEvents = Buffer.from(encodeEvents(run.events));
    const comparedSamples = Buffer.from(record(run.samples.length, SIGNALS.length, STEP_MS, index => run.samples[index]));
    assert.ok(comparedEvents.equals(Buffer.from(stored.events, "base64")),
      "Recomputed events disagree for branch " + (i + 1));
    assert.ok(comparedSamples.equals(Buffer.from(stored.samples, "base64")),
      "Recomputed samples disagree for branch " + (i + 1));
    console.log("Letter", result.focus, "branch", i + 1, "verified",
      run.events.length, "events and", run.samples.length, "samples");
  }
}
