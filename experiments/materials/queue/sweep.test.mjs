import test from "node:test";
import assert from "node:assert/strict";
import { trial, observations } from "./sweep.mjs";
import { simulate } from "./model.mjs";

test("the sensitivity study reproduces both original controls for all three arrival rates", () => {
  for (const rate of [60, 90, 120])
    for (const classify of [false, true])
      for (const outage of [false, true]) {
        const run = simulate({ rate, classified: classify, outage });
        const ages = run.events
          .filter((e) => e.id % 10 && ["dead", "ack"].includes(e.kind))
          .map((e) => e.tick - ((e.id - 1) * 3600) / rate)
          .sort((a, b) => a - b);
        assert.deepEqual(
          trial({ rate, classify, durationMs: outage ? 2000 : 0 }),
          {
            attempts: run.tried,
            finish: run.finish,
            lost: run.samples.at(-1)[5] - rate,
            p95: ages[Math.ceil(ages.length * 0.95) - 1],
          },
        );
      }
});

// Check the nonuniform delays with a direct service loop. Enqueue all
// messages eligible at this tick, then occupy each free worker in turn.
function direct(startMs, durationMs) {
  const workers = Array(5).fill(null),
    fifo = [],
    ages = [],
    future = new Map();
  let attempts = 0,
    lost = 0,
    tick = -2,
    permanent = 0;
  while (ages.length + permanent < 900) {
    tick += 2;
    if (tick > 90000) throw Error("Did not drain");
    for (const [index, job] of workers.entries())
      if (job && job.end === tick) {
        workers[index] = null;
        if (job.id % 10 === 0) {
          permanent++;
          continue;
        }
        const failed =
          tick >= startMs * 3.6 && tick < (startMs + durationMs) * 3.6;
        if (failed && job.attempt < 3) {
          const eligible = tick + 3600 * job.attempt;
          if (!future.has(eligible)) future.set(eligible, []);
          future.get(eligible).push(job);
        } else {
          ages.push(tick - job.born);
          if (failed) lost++;
        }
      }
    if (tick < 36000 && tick % 40 === 0)
      fifo.push({ id: 1 + tick / 40, born: tick, attempt: 0 });
    if (future.has(tick)) fifo.push(...future.get(tick));
    for (let i = 0; i < 5 && fifo.length; i++)
      if (!workers[i]) {
        const job = fifo.shift();
        job.end = tick + 180;
        job.attempt++;
        attempts++;
        workers[i] = job;
      }
  }
  ages.sort((a, b) => a - b);
  return {
    finish: tick,
    attempts,
    lost,
    p95: ages[Math.ceil(ages.length * 0.95) - 1],
  };
}

test("a second scheduling method agrees on nonuniform retry delays", () => {
  for (const startMs of [0, 40, 4000, 7960, 8000])
    for (const durationMs of [2000, 3000, 4000]) {
      const result = trial({
        startMs,
        durationMs,
        waitMs: [1000, 2000],
      });
      assert.deepEqual(result, direct(startMs, durationMs));
    }
});

test("phase and duration sweep preserves its counterexamples and recovery bound", () => {
  const results = [...observations()];
  assert.equal(results.length, 6633);
  assert.equal(new Set(results.map((r) => r.startMs)).size, 201);
  for (const row of results) {
    assert.ok(row.lost >= 0 && row.lost <= 9 * row.rate);
    if (row.waitMs[0] + row.waitMs[1] + 100 >= row.durationMs)
      assert.equal(row.lost, 0);
  }
  function losses(rate, durationMs, classify, first, second) {
    const group = results.filter(
      (row) =>
        row.rate === rate &&
        row.durationMs === durationMs &&
        row.classify === classify &&
        row.waitMs[0] === first &&
        row.waitMs[1] === second,
    );
    assert.equal(group.length, 201);
    return [
      group.filter((row) => row.lost > 0).length,
      Math.max(...group.map((row) => row.lost)),
    ];
  }
  assert.deepEqual(losses(90, 2000, false, 500, 500), [69, 11]);
  assert.deepEqual(losses(90, 2000, true, 500, 500), [201, 13]);
  assert.deepEqual(losses(90, 2000, true, 750, 750), [0, 0]);
  assert.deepEqual(losses(90, 3000, true, 1000, 1000), [201, 10]);
  assert.deepEqual(losses(90, 3000, true, 1000, 2000), [0, 0]);
  assert.deepEqual(losses(90, 4000, true, 1000, 2000), [21, 40]);
});

test("refuse timings that cannot be represented in ticks", () => {
  assert.throws(() => trial({ startMs: 1 }), RangeError);
  assert.throws(() => trial({ waitMs: [500] }), RangeError);
  assert.throws(() => trial({ durationMs: -1 }), RangeError);
});
