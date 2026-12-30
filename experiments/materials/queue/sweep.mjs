// Independent stress case for a single FIFO with five identical servers.
// Keep this separate from model.mjs. Only that model has branches, lane B,
// inspectable workers and the message ledger used by the interactive study.
import { argv } from "node:process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const HZ = 3600,
  PER_MS = HZ / 1000;
const STARTS = Array.from({ length: 201 }, (_, i) => i * 40);
export const FIXED = [125, 250, 500, 750, 1000, 1500];

export function trial({
  rate = 90,
  classify = true,
  startMs = 4000,
  durationMs = 2000,
  waitMs = [500, 500],
} = {}) {
  if (
    ![60, 90, 120].includes(rate) ||
    typeof classify !== "boolean" ||
    !Array.isArray(waitMs) ||
    waitMs.length !== 2 ||
    [startMs, durationMs, ...waitMs].some(
      (ms) =>
        typeof ms !== "number" ||
        ms < 0 ||
        ms > 60000 ||
        !Number.isSafeInteger(ms * PER_MS),
    )
  )
    throw RangeError(
      "Expected bounded timings that fit an integer number of ticks",
    );
  const begins = startMs * PER_MS,
    ends = begins + durationMs * PER_MS;
  const total = 10 * rate,
    interval = HZ / rate;
  const completions = new Array(5).fill(0);
  // One ordered eligibility list per attempt. Longer delays on the second
  // retry can change the relative order of retries of different generations.
  const retries = [[], [], []],
    positions = [0, 0, 0],
    latencies = [];
  let fresh = 0,
    attempts = 0,
    lost = 0,
    finish = 0;
  while (true) {
    let generation = 0,
      sequence = -1,
      ready = fresh < total ? fresh * interval : Infinity;
    for (const n of [1, 2]) {
      const job = retries[n][positions[n]];
      // Fresh arrivals beat returning retries. Among simultaneous returns,
      // use the order in which the delays were scheduled.
      if (
        job &&
        (job.ready < ready || (job.ready === ready && job.sequence < sequence))
      ) {
        generation = n;
        ready = job.ready;
        sequence = job.sequence;
      }
    }
    if (!Number.isFinite(ready)) break;
    const id =
      generation === 0
        ? ++fresh
        : retries[generation][positions[generation]++].id;
    const slot = attempts % 5;
    finish = Math.max(ready, completions[slot]) + 180;
    completions[slot] = finish;
    attempts++;
    const invalid = id % 10 === 0;
    const failed = invalid || (finish >= begins && finish < ends);
    if (failed && generation < 2 && !(classify && invalid)) {
      retries[generation + 1].push({
        id,
        ready: finish + waitMs[generation] * PER_MS,
        sequence: attempts,
      });
    } else if (!invalid) {
      if (failed) lost++;
      latencies.push(finish - (id - 1) * interval);
    }
  }
  if (latencies.length !== rate * 9) throw Error("Valid messages went missing");
  latencies.sort((a, b) => a - b);
  return {
    attempts,
    finish,
    lost,
    p95: latencies[Math.ceil(latencies.length * 0.95) - 1],
  };
}

export function* observations() {
  for (const [rate, durationMs] of [
    [90, 2000],
    [60, 2000],
    [120, 2000],
    [90, 3000],
    [90, 4000],
  ]) {
    const choices = rate === 90 && durationMs === 2000 ? FIXED : [500, 1000];
    const policies = choices.flatMap((delay) =>
      [false, true].map((classify) => ({ classify, waitMs: [delay, delay] })),
    );
    policies.push({ classify: true, waitMs: [1000, 2000] });
    for (const { classify, waitMs } of policies)
      for (const startMs of STARTS) {
        const params = { rate, durationMs, classify, waitMs, startMs };
        yield { ...params, ...trial(params) };
      }
  }
}

function report(raw) {
  const groups = new Map();
  if (raw)
    console.log(
      "rate,outage_ms,classify,delay1_ms,delay2_ms,start_ms,attempts,finish_ticks,lost_valid,valid_p95_ticks",
    );
  for (const row of observations()) {
    if (raw) {
      console.log(
        [
          row.rate,
          row.durationMs,
          +row.classify,
          ...row.waitMs,
          row.startMs,
          row.attempts,
          row.finish,
          row.lost,
          row.p95,
        ].join(","),
      );
      continue;
    }
    const key = [
      row.rate,
      row.durationMs,
      row.classify ? "classify" : "all",
      row.waitMs.join("/"),
    ].join(" | ");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  if (raw) return;
  console.log(
    "| Rate | Outage ms | Policy | Delays ms | Runs with loss | Mean lost | Worst lost | Mean attempts | Mean drain s | Worst p95 s |",
  );
  console.log("|---:|---:|---|---|---:|---:|---:|---:|---:|---:|");
  for (const [key, rows] of groups) {
    const avg = (field) =>
      rows.reduce((total, row) => total + row[field], 0) / rows.length;
    const worst = (field) => Math.max(...rows.map((row) => row[field]));
    console.log(
      `| ${key} | ${rows.filter((row) => row.lost > 0).length} | ${avg("lost").toFixed(2)} | ${worst("lost")} | ${avg("attempts").toFixed(1)} | ${(avg("finish") / HZ).toFixed(3)} | ${(worst("p95") / HZ).toFixed(3)} |`,
    );
  }
}

if (argv[1] && pathToFileURL(resolve(argv[1])).href === import.meta.url)
  report(argv.includes("--csv"));
