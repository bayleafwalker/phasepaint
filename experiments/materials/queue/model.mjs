// One finite, deterministic simulation. Rendering and playback have no authority
// over when a message arrives, starts service, fails, rejoins or completes.
export const TICKS_PER_SECOND = 3600;
export const SAMPLE_MS = 100;
export const SAMPLE_TICKS = 360;
export const WORKERS = 5;
export const DEFAULTS = Object.freeze({
  rate: 90,
  bad: 1,
  limit: 3,
  outage: false,
  classified: false,
  shared: false,
});

const HZ = TICKS_PER_SECOND;
const RETRY_DELAY = HZ / 2;
const SERVICE = { A: HZ / 20, B: HZ / 10 };
const MASK = { arrive: 1, start: 2, ack: 4, dead: 8, delay: 16, rejoin: 16 };
const LABEL = {
  arrive: "Arrived",
  rejoin: "Rejoined FIFO",
  ack: "Acknowledged",
  delay: "Failed → retry delay",
  dead: "Failed → dead letter",
};
const POLICY = ["limit", "classified", "outage"];
const COMPLETE = 0,
  ARRIVAL = 1,
  RETURN = 2;

function rulesFor(options) {
  const rules = { ...DEFAULTS, ...options };
  if (
    Object.keys(rules).some((key) => !Object.hasOwn(DEFAULTS, key)) ||
    ![60, 90, 120].includes(rules.rate) ||
    ![0, 1].includes(rules.bad) ||
    ![1, 2, 3].includes(rules.limit) ||
    ["outage", "classified", "shared"].some(
      (key) => typeof rules[key] !== "boolean",
    )
  )
    throw new RangeError("Unsupported queue study rules");
  return Object.freeze(rules);
}

function checkTick(tick) {
  if (!Number.isSafeInteger(tick) || tick < 0)
    throw new RangeError("Expected a nonnegative integer tick");
}

function schedule(initialRules, changes) {
  const calendar = new Map();
  const events = [];
  const workers = Array(WORKERS).fill(null);
  const queues = { A: [], B: [] };
  let next = "A";
  let rules = initialRules;
  let revision = 0;

  function at(tick, priority, job) {
    if (!calendar.has(tick)) calendar.set(tick, [[], [], []]);
    calendar.get(tick)[priority].push(job);
  }

  for (let i = 0; i < rules.rate * 10; i++) {
    at((i * HZ) / rules.rate, ARRIVAL, {
      id: i + 1,
      lane: "A",
      attempt: 0,
      worker: null,
    });
  }
  if (rules.shared) {
    for (let i = 0; i < 180; i++) {
      at(2 * HZ + i * (HZ / 30), ARRIVAL, {
        id: `B${i + 1}`,
        lane: "B",
        attempt: 0,
        worker: null,
      });
    }
  }

  function emit(tick, job, kind, reason = null) {
    events.push(Object.freeze({ tick, ...job, kind, reason }));
  }

  function dispatch(tick) {
    while (queues.A.length || queues.B.length) {
      const index = workers.indexOf(null);
      if (index < 0) return;
      const lane = queues[next].length ? next : next === "A" ? "B" : "A";
      next = lane === "A" ? "B" : "A";
      const job = queues[lane].shift();
      workers[index] = job;
      job.worker = index + 1;
      job.attempt++;
      emit(tick, job, "start");
      at(tick + SERVICE[lane], COMPLETE, job);
    }
  }

  function complete(tick, job) {
    workers[job.worker - 1] = null;
    // The dependency can recover. A malformed message cannot. If both apply,
    // a known permanent fault takes precedence over the transient failure.
    let reason = null;
    if (job.lane === "A") {
      if (rules.bad && job.id % 10 === 0) reason = "permanent";
      else if (rules.outage && tick >= 4 * HZ && tick < 6 * HZ)
        reason = "transient";
    }
    if (!reason) emit(tick, job, "ack");
    else if (
      job.attempt >= rules.limit ||
      (rules.classified && reason === "permanent")
    ) {
      emit(tick, job, "dead", reason);
    } else {
      emit(tick, job, "delay", reason);
      at(tick + RETRY_DELAY, RETURN, job);
    }
    job.worker = null;
  }

  // Ten ticks divide every permitted arrival interval, delay and service
  // duration. A policy change can occur between events and takes effect at
  // the next decision. At a tie, dispatch after EACH event in insertion order.
  for (let tick = 0; calendar.size; tick += 10) {
    const bucket = calendar.get(tick);
    if (!bucket) continue;
    while (revision < changes.length && changes[revision].tick <= tick) {
      rules = changes[revision++].rules;
    }
    calendar.delete(tick);
    for (const [priority, jobs] of bucket.entries()) {
      for (const job of jobs) {
        if (priority === COMPLETE) complete(tick, job);
        else {
          emit(tick, job, priority === ARRIVAL ? "arrive" : "rejoin");
          queues[job.lane].push(job);
        }
        dispatch(tick);
      }
    }
  }
  return Object.freeze(events);
}

// Project the ledger into counters. Each cursor owns its state. Backward
// seeks create a new cursor rather than rewinding a live producer.
function projector(events) {
  const empty = () => ({
    arrived: 0,
    waiting: [],
    busy: 0,
    delayed: 0,
    done: 0,
    dead: 0,
  });
  const a = empty(),
    b = empty();
  const workers = Array(WORKERS).fill(null);
  const born = new Map();
  let index = 0,
    tried = 0;
  function apply(event) {
    const state = event.lane === "A" ? a : b;
    switch (event.kind) {
      case "arrive":
        born.set(event.id, event.tick);
        state.arrived++;
        state.waiting.push(event.id);
        break;
      case "rejoin":
        state.delayed--;
        state.waiting.push(event.id);
        break;
      case "start":
        if (
          state.waiting.shift() !== event.id ||
          workers[event.worker - 1] !== null
        )
          throw new Error("Dispatch violated FIFO or worker exclusivity");
        workers[event.worker - 1] = event.id;
        state.busy++;
        tried++;
        break;
      default:
        if (workers[event.worker - 1] !== event.id)
          throw new Error("Completion without worker ownership");
        workers[event.worker - 1] = null;
        state.busy--;
        if (event.kind === "ack") state.done++;
        else if (event.kind === "delay") state.delayed++;
        else state.dead++;
    }
  }
  return (tick) => {
    while (index < events.length && events[index].tick <= tick)
      apply(events[index++]);
    const mask = { A: 0, B: 0 };
    for (
      let i = index - 1;
      i >= 0 && events[i].tick > tick - SAMPLE_TICKS;
      i--
    ) {
      mask[events[i].lane] |= MASK[events[i].kind];
    }
    function row(state, bits) {
      const { arrived, waiting, busy, delayed, done, dead } = state;
      if (arrived !== waiting.length + busy + delayed + done + dead)
        throw new Error("Message imbalance");
      const age = waiting.length
        ? Math.round(((tick - born.get(waiting[0])) * 1000) / HZ)
        : 0;
      return [arrived, waiting.length, busy, delayed, done, dead, age, bits];
    }
    const A = row(a, mask.A);
    const B = row(b, mask.B);
    const total = A.slice(0, 6).map((count, i) => count + B[i]);
    total.push(Math.max(A[6], B[6]), A[7] | B[7]);
    return {
      tick,
      row: total,
      lanes: { A, B },
      workers: [...workers],
      tried,
      heads: { A: a.waiting[0] ?? null, B: b.waiting[0] ?? null },
    };
  };
}

function run(initialRules, changes) {
  const events = schedule(initialRules, changes);
  const trails = new Map();
  for (const event of events) {
    if (!trails.has(event.id)) trails.set(event.id, []);
    trails.get(event.id).push(event);
  }
  const trail = (id) => [...(trails.get(id) ?? [])];
  const history = trail(10).map(({ tick, kind, attempt }) => [
    tick,
    kind === "start" ? `Attempt ${attempt} starts` : LABEL[kind],
  ]);
  const finish = events.at(-1).tick;
  const end = Math.max(
    17 * HZ,
    Math.ceil(finish / SAMPLE_TICKS) * SAMPLE_TICKS,
  );
  const samples = [],
    lanes = { A: [], B: [] };
  const frame = projector(events);
  let sample;
  for (let tick = 0; tick <= end; tick += SAMPLE_TICKS) {
    sample = frame(tick);
    samples.push(sample.row);
    lanes.A.push(sample.lanes.A);
    lanes.B.push(sample.lanes.B);
  }
  const [arrived, , , , done, dead] = sample.row;
  if (
    arrived !== done + dead ||
    arrived !== initialRules.rate * 10 + (initialRules.shared ? 180 : 0)
  ) {
    throw new Error("Queue failed to drain");
  }

  let inspect = projector(events),
    last = -1;
  function stateAt(tick) {
    checkTick(tick);
    if (tick < last) inspect = projector(events);
    last = tick;
    return inspect(tick);
  }
  return {
    samples,
    history,
    tried: sample.tried,
    finish,
    events,
    trail,
    lanes,
    stateAt,
    initialRules,
    changes: Object.freeze(changes),
    rules: changes.at(-1)?.rules ?? initialRules,
  };
}

export function simulate(options = {}) {
  return run(rulesFor(options), []);
}

// Branch from decision history. A delay already committed by an earlier
// failure remains scheduled. Future changes on the parent branch are dropped.
export function branch(parent, patch, tick = 0) {
  checkTick(tick);
  if (
    !Object.keys(patch).length ||
    Object.keys(patch).some((key) => !POLICY.includes(key))
  )
    throw new RangeError("Branches can change limit, classified or outage");
  if (tick > parent.finish) throw new RangeError("Cannot branch after drain");
  const prior = parent.changes.filter((change) => change.tick < tick);
  const base = prior.at(-1)?.rules ?? parent.initialRules;
  const rules = rulesFor({ ...base, ...patch });
  if (!tick) return run(rules, []);
  return run(parent.initialRules, [...prior, Object.freeze({ tick, rules })]);
}

function firstDifference(a, b, equals, timestamp) {
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const left = a[index] ?? null,
      right = b[index] ?? null;
    if (!left || !right || !equals(left, right)) {
      return { tick: timestamp(index, left, right), index, left, right };
    }
  }
  return null;
}

export function compare(left, right) {
  const first = firstDifference(
    left.events,
    right.events,
    (a, b) => Object.keys(a).every((key) => a[key] === b[key]),
    (_, a, b) => Math.min(a?.tick ?? Infinity, b?.tick ?? Infinity),
  );
  const sample = firstDifference(
    left.samples,
    right.samples,
    (a, b) => a.every((value, i) => value === b[i]),
    (index) => index * SAMPLE_TICKS,
  );
  const difference = (i) => right.samples.at(-1)[i] - left.samples.at(-1)[i];
  return {
    first,
    sample,
    delta: {
      attempts: right.tried - left.tried,
      finish: right.finish - left.finish,
      done: difference(4),
      dead: difference(5),
    },
  };
}
