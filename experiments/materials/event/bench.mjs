import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { read } from "../recording/trace.mjs";
import { exampleCases, recompute } from "./cases.mjs";
import { HZ, openEvents } from "./ledger.mjs";
import { standalone } from "./build.mjs";

const samples = 9;
const seeks = 128;
const size = value => [Buffer.byteLength(value), gzipSync(value, { level: 9 }).length];
const fmt = value => value.toFixed(3);
let checksum = 0;
const model = readFileSync(new URL("../queue/model.mjs", import.meta.url));

function median(run) {
  for (let i = 0; i < 3; i++) run();
  const measurements = [];
  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    run();
    measurements.push(performance.now() - start);
  }
  measurements.sort((a, b) => a - b);
  return fmt(measurements[Math.floor(samples / 2)]);
}

function ticksFor(end) {
  let state = 0x6a09e667;
  return Array.from({ length: seeks }, () => {
    state = Math.imul(1664525, state) + 1013904223 >>> 0;
    return state % (end + 1);
  });
}

const cases = exampleCases();
const output = [];
for (const { data, runs, payloads } of cases) {
  for (const [i, run] of runs.entries()) {
    const { initial } = data;
    const { edits } = data.branches[i];
    const { events, samples } = payloads[i];
    const ticks = ticksFor(run.finish);
    const recipe = JSON.stringify({ model: "queue/model.mjs@8d930c5", tickHz: HZ, initial, edits });
    const methods = [
      ["Sampled", samples, () => read(samples),
        (reader, tick) => reader.at(Math.floor(tick * 1000 / HZ))],
      ["Exact", events, () => openEvents(events, initial, edits),
        (reader, tick) => reader.rowAt(tick)],
      ["Compute", recipe, () => recompute(initial, edits),
        (reader, tick) => reader.stateAt(tick).row],
    ];
    for (const [method, bytes, open, rowAt] of methods) {
      const reader = open();
      const openMs = median(open);
      const seekMs = median(() => {
        for (const tick of ticks) checksum += rowAt(reader, tick)[4];
      });
      const [raw, gzip] = size(bytes);
      output.push({ letter: data.focus, editTick: edits.at(-1).tick, method, raw, gzip, openMs, seekMs });
    }
  }
}
console.log("Node", process.version, process.platform, process.arch);
console.log("Medians in ms. Three warm-up iterations, nine measured, 128 mixed seeks per batch.");
console.log("Individual payloads use gzip level 9. Events and samples exclude recipe metadata.");
console.table(output);
console.log("Model source (raw, gzip)", ...size(model));
console.log("Offline HTML (raw, gzip)", ...size(standalone(cases)));
for (const { data } of cases)
  console.log("Portable letter " + data.focus + " JSON (raw, gzip)", ...size(JSON.stringify(data) + "\n"));
console.log("Counter checksum", checksum);
