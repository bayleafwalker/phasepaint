import { branch, simulate } from "../queue/model.mjs";
import { record } from "../recording/trace.mjs";
import { encodeEvents, HZ, STEP_MS, SIGNALS, validateRecipe } from "./ledger.mjs";
import { FORMAT } from "./comparison.mjs";

export function recompute(initial, edits) {
  validateRecipe(initial, edits);
  let run = simulate(initial);
  for (const { tick, patch } of edits) run = branch(run, patch, tick);
  return run;
}

export function buildCase(focus, rules, editsByBranch) {
  const initial = simulate(rules).initialRules;
  const runs = editsByBranch.map(edits => recompute(initial, edits));
  const payloads = runs.map(run => ({
    events: encodeEvents(run.events),
    samples: record(run.samples.length, SIGNALS.length, STEP_MS, i => run.samples[i]),
  }));
  const branches = payloads.map(({ events, samples }, i) => ({
    edits: editsByBranch[i],
    events: Buffer.from(events).toString("base64"),
    samples: Buffer.from(samples).toString("base64"),
  }));
  return {
    data: { format: FORMAT, tickHz: HZ, focus, initial, branches },
    runs, payloads,
  };
}

export function exampleCases() {
  return [
    buildCase(10, { outage: true }, [540, 541].map(tick => [
      { tick, patch: { classified: true } },
    ])),
    buildCase(357, { classified: true, outage: true }, [19820, 19821].map(tick => [
      { tick, patch: { outage: false } },
    ])),
  ];
}
