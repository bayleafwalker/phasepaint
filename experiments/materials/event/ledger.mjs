// MEV1 is specific to the queue experiment. See FORMAT.md.
export const HZ = 3600;
export const STEP_MS = 100;
export const STEP_TICKS = HZ * STEP_MS / 1000;
export const SIGNALS = Object.freeze([
  "Arrived", "Waiting", "In service", "On delay", "Delivered", "Dead letters",
  "Oldest waiting (ms)", "Activity mask",
]);
const KINDS = ["arrive", "start", "ack", "dead", "delay", "rejoin"];
const REASONS = [null, "permanent", "transient"];
const ACTIVITY = [1, 2, 4, 8, 16, 16];
const MAGIC = 0x3156454d;
const HEADER_BYTES = 8;
const EVENT_BYTES = 8;
const MAX_EVENTS = 20000;
const MAX_TICK = 1000000;

function require(ok, message = "Malformed event record") {
  if (!ok) throw new RangeError(message);
}

function integer(value, low, high) {
  return Number.isSafeInteger(value) && value >= low && value <= high;
}

function upperBound(length, predicate) {
  let low = 0;
  while (low < length) {
    const middle = Math.floor((low + length) / 2);
    if (predicate(middle)) low = middle + 1;
    else length = middle;
  }
  return low;
}

const POLICY_FIELDS = Object.freeze(["classified", "limit", "outage"]);
const INITIAL_KEYS = ["bad", "classified", "limit", "outage", "rate", "shared"];

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function validateRecipe(initial, edits) {
  const validPolicy = value => typeof value.classified === "boolean" &&
    typeof value.outage === "boolean" && [1, 2, 3].includes(value.limit);
  require(isRecord(initial) &&
    Object.keys(initial).sort().join() === INITIAL_KEYS.join() &&
    validPolicy(initial) && [0, 1].includes(initial.bad) &&
    [60, 90, 120].includes(initial.rate) && typeof initial.shared === "boolean",
  "Unsupported initial queue rules");
  require(Array.isArray(edits) && edits.length <= 64, "Too many policy edits");
  let last = 0;
  for (const edit of edits) {
    require(isRecord(edit) && Object.keys(edit).length === 2 &&
      integer(edit.tick, last + 1, MAX_TICK) && isRecord(edit.patch),
    "Expected policy edits in strictly increasing tick order");
    const keys = Object.keys(edit.patch);
    require(keys.length > 0 && keys.every(key => POLICY_FIELDS.includes(key)) &&
      validPolicy({ ...initial, ...edit.patch }), "Unsupported policy edit");
    last = edit.tick;
  }
}

export function encodeEvents(events) {
  require(integer(events.length, 1, MAX_EVENTS));
  const bytes = new Uint8Array(HEADER_BYTES + EVENT_BYTES * events.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, events.length, true);
  for (const [index, event] of events.entries()) {
    const kind = KINDS.indexOf(event.kind);
    const reason = REASONS.indexOf(event.reason);
    const number = event.lane === "B" ? -Number(String(event.id).slice(1)) : event.id;
    require(integer(event.tick, 0, MAX_TICK) &&
      integer(number, -180, 1200) && number !== 0 &&
      kind !== -1 && reason !== -1 && integer(event.attempt, 0, 3) &&
      (event.worker === null || integer(event.worker, 1, 5)));
    const offset = HEADER_BYTES + index * EVENT_BYTES;
    view.setUint32(offset, event.tick, true);
    view.setInt16(offset + 4, number, true);
    bytes[offset + 6] = kind | (reason << 3);
    bytes[offset + 7] = event.attempt * 16 + (event.worker ?? 0);
  }
  return bytes;
}

export function openEvents(input, initial, edits) {
  validateRecipe(initial, edits);
  require(input instanceof Uint8Array &&
    integer(input.length, HEADER_BYTES, HEADER_BYTES + EVENT_BYTES * MAX_EVENTS));
  const bytes = new Uint8Array(input);
  const view = new DataView(bytes.buffer);
  const length = view.getUint32(4, true);
  require(view.getUint32(0, true) === MAGIC && integer(length, 1, MAX_EVENTS) &&
    bytes.length === HEADER_BYTES + EVENT_BYTES * length);
  const offset = index => HEADER_BYTES + index * EVENT_BYTES;
  const tickAt = index => view.getUint32(offset(index), true);

  function eventAt(index) {
    if (!integer(index, 0, length - 1)) return null;
    const at = offset(index);
    const number = view.getInt16(at + 4, true);
    return {
      tick: tickAt(index),
      id: number < 0 ? "B" + -number : number,
      lane: number < 0 ? "B" : "A",
      attempt: bytes[at + 7] >> 4,
      worker: (bytes[at + 7] & 15) || null,
      kind: KINDS[bytes[at + 6] & 7],
      reason: REASONS[bytes[at + 6] >> 3],
    };
  }

  // One forward validation pass also builds a small in-memory index. Event
  // index is the file order and is meaningful even when ticks are equal.
  const messages = new Map();
  const trails = new Map();
  const queues = { A: [], B: [] };
  const workers = new Array(5).fill(null);
  const counts = new Int32Array(6 * (length + 1));
  const heads = new Int32Array(length + 1).fill(-1);
  let last = -1;
  let policy = { ...initial };
  let revision = 0;
  let attempts = 0;
  for (let index = 0; index < length; index++) {
    const event = eventAt(index);
    const { tick, id, lane, attempt, worker, kind, reason } = event;
    require(integer(tick, 0, MAX_TICK) && tick >= last &&
      kind !== undefined && reason !== undefined &&
      integer(attempt, 0, 3) && (worker === null || integer(worker, 1, 5)));
    last = tick;
    while (revision < edits.length && edits[revision].tick <= tick)
      policy = { ...policy, ...edits[revision++].patch };
    const row = counts.subarray(6 * index, 6 * (index + 1));
    const next = counts.subarray(6 * (index + 1), 6 * (index + 2));
    next.set(row);
    const waiting = queues[lane];
    let message = messages.get(id);
    if (kind === "arrive") {
      const expected = lane === "A" ?
        integer(id, 1, initial.rate * 10) && tick === (id - 1) * HZ / initial.rate :
        initial.shared && integer(Number(id.slice(1)), 1, 180) &&
        tick === 2 * HZ + (Number(id.slice(1)) - 1) * HZ / 30;
      require(expected && !message && attempt === 0 && worker === null && reason === null);
      message = { state: "waiting", born: tick, attempt: 0 };
      messages.set(id, message);
      waiting.push(id);
      next[0]++;
      next[1]++;
    } else {
      require(message);
      if (kind === "rejoin") {
        require(message.state === "delay" && message.due === tick &&
          attempt === message.attempt && worker === null && reason === null);
        message.state = "waiting";
        waiting.push(id);
        next[3]--;
        next[1]++;
      } else if (kind === "start") {
        require(message.state === "waiting" && waiting[0] === id &&
          attempt === message.attempt + 1 && worker !== null &&
          workers[worker - 1] === null && reason === null);
        waiting.shift();
        workers[worker - 1] = id;
        Object.assign(message, {
          state: "busy", attempt, due: tick + HZ / (lane === "A" ? 20 : 10),
        });
        attempts++;
        next[1]--;
        next[2]++;
      } else {
        const cause = lane !== "A" ? null :
          initial.bad && id % 10 === 0 ? "permanent" :
          policy.outage && tick >= 4 * HZ && tick < 6 * HZ ? "transient" : null;
        const exhausted = attempt >= policy.limit || (policy.classified && cause === "permanent");
        const result = cause === null ? "ack" : exhausted ? "dead" : "delay";
        require(worker !== null && workers[worker - 1] === id &&
          message.state === "busy" && message.due === tick &&
          attempt === message.attempt && reason === cause && kind === result,
        "Event contradicts the recorded queue policy or worker state");
        workers[worker - 1] = null;
        Object.assign(message, { state: kind, due: tick + HZ / 2 });
        next[2]--;
        next[kind === "ack" ? 4 : kind === "dead" ? 5 : 3]++;
      }
    }
    if (next[1]) {
      heads[index + 1] = Math.min(
        messages.get(queues.A[0])?.born ?? Infinity,
        messages.get(queues.B[0])?.born ?? Infinity,
      );
    }
    if (!trails.has(id)) trails.set(id, []);
    trails.get(id).push(index);
  }
  const final = counts.subarray(6 * length);
  const total = initial.rate * 10 + (initial.shared ? 180 : 0);
  require(final[0] === total && final[4] + final[5] === total &&
    revision === edits.length, "Incomplete queue history");

  function ordinalAt(tick) {
    require(integer(tick, 0, MAX_TICK), "Expected an exact integer tick");
    return upperBound(length, index => tickAt(index) <= tick);
  }

  function rowAt(tick, ordinal = ordinalAt(tick)) {
    // Ordinal counts the applied events. Passing it explicitly allows an
    // intermediate state within the sequence of events sharing a tick.
    require(integer(tick, 0, MAX_TICK) && integer(ordinal, 0, length) &&
      (ordinal === 0 || tickAt(ordinal - 1) <= tick) &&
      (ordinal === length || tickAt(ordinal) >= tick), "Inconsistent tick and event ordinal");
    const waitingSince = heads[ordinal];
    let activity = 0;
    for (let i = ordinal - 1; i >= 0 && tickAt(i) > tick - STEP_TICKS; i--)
      activity |= ACTIVITY[bytes[offset(i) + 6] & 7];
    return [
      ...counts.subarray(6 * ordinal, 6 * (ordinal + 1)),
      waitingSince < 0 ? 0 : Math.round((tick - waitingSince) * 1000 / HZ),
      activity,
    ];
  }

  return Object.freeze({
    length, lastTick: last, attempts,
    eventAt, ordinalAt, rowAt,
    trail(id) { return (trails.get(id) ?? []).map(index => ({ index, ...eventAt(index) })); },
  });
}
