/*
 * A deliberately small policy oracle for the event study.
 *
 * It is not a decoder and it does not import queue/model.mjs or ledger.mjs.
 * Jobs live in an ordered agenda, workers own their active job, and policy
 * changes are applied before all decisions at their integer tick. The test
 * compares its event projection with the checked-in model for the four
 * published #10/#357 histories.
 */
const HZ = 3600;
const SERVICE = 180;
const RETRY_DELAY = 1800;
const WORKERS = 5;

function rules(options = {}) {
  return { rate: 90, bad: 1, limit: 3, outage: false, classified: false, ...options };
}

function policyAt(base, changes, tick) {
  let result = base;
  for (const change of changes) {
    if (change.tick > tick) break;
    result = { ...result, ...change.patch };
  }
  return result;
}

function enqueue(agenda, event, sequence) {
  agenda.push({ ...event, sequence: sequence.value++ });
}

function compareAgenda(left, right) {
  return left.tick - right.tick || left.priority - right.priority ||
    left.sequence - right.sequence;
}

export function simulatePolicy(options = {}, changes = []) {
  const initial = rules(options);
  const edits = [...changes].sort((a, b) => a.tick - b.tick);
  const agenda = [];
  const sequence = { value: 0 };
  const queues = [];
  const workers = Array(WORKERS).fill(null);
  const events = [];

  for (let id = 1; id <= initial.rate * 10; id++) {
    enqueue(agenda, { tick: (id - 1) * HZ / initial.rate,
      priority: 1, type: "arrival", job: { id, attempt: 0, worker: null } }, sequence);
  }

  const emit = (tick, job, kind, reason = null) => {
    events.push({ tick, id: job.id, lane: "A", attempt: job.attempt,
      worker: job.worker, kind, reason });
  };

  const dispatch = (tick) => {
    while (queues.length && workers.includes(null)) {
      const job = queues.shift();
      const worker = workers.indexOf(null) + 1;
      job.worker = worker;
      job.attempt++;
      workers[worker - 1] = job;
      emit(tick, job, "start");
      enqueue(agenda, { tick: tick + SERVICE, priority: 0,
        type: "complete", job }, sequence);
    }
  };

  while (agenda.length) {
    agenda.sort(compareAgenda);
    const current = agenda.shift();
    const policy = policyAt(initial, edits, current.tick);
    if (current.type === "arrival" || current.type === "rejoin") {
      const job = current.job;
      job.worker = null;
      emit(current.tick, job, current.type === "arrival" ? "arrive" : "rejoin");
      queues.push(job);
      dispatch(current.tick);
      continue;
    }

    const job = current.job;
    const worker = job.worker;
    if (workers[worker - 1] !== job) throw Error("Oracle worker ownership mismatch");
    workers[worker - 1] = null;
    let reason = null;
    if (policy.bad && job.id % 10 === 0) reason = "permanent";
    else if (policy.outage && current.tick >= 4 * HZ && current.tick < 6 * HZ)
      reason = "transient";
    if (!reason) emit(current.tick, job, "ack");
    else if (job.attempt >= policy.limit || (policy.classified && reason === "permanent"))
      emit(current.tick, job, "dead", reason);
    else {
      emit(current.tick, job, "delay", reason);
      job.worker = null;
      enqueue(agenda, { tick: current.tick + RETRY_DELAY, priority: 2,
        type: "rejoin", job }, sequence);
    }
    job.worker = null;
    dispatch(current.tick);
  }
  return events;
}

export function sameEvents(left, right) {
  if (left.length !== right.length) return false;
  return left.every((event, index) => {
    const other = right[index];
    return ["tick", "id", "lane", "attempt", "worker", "kind", "reason"]
      .every(key => event[key] === other[key]);
  });
}
