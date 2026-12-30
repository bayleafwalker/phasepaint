import { read } from "../recording/trace.mjs";
import { HZ, STEP_MS, STEP_TICKS, SIGNALS, openEvents } from "./ledger.mjs";

export const FORMAT = "phasepaint.queue-comparison/1";

function require(ok, message) {
  if (!ok) throw new RangeError(message);
}

function decode(text, maxBytes) {
  require(typeof text === "string" && text.length <= Math.ceil(maxBytes / 3) * 4 &&
    /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(text),
  "Malformed encoded recording");
  return Uint8Array.from(atob(text), character => character.charCodeAt(0));
}

function equalRows(left, right) {
  return left.length === right.length && left.every((value, i) => value === right[i]);
}

function openBranch(source, initial) {
  require(source && typeof source === "object" && Object.keys(source).length === 3,
    "Expected policy edits, an event record and a sampled record");
  const { edits, events, samples } = source;
  const eventBytes = decode(events, 160008);
  const sampleBytes = decode(samples, 1048576);
  const ledger = openEvents(eventBytes, initial, edits);
  const sampled = read(sampleBytes);
  const count = Math.max(171, 1 + Math.ceil(ledger.lastTick / STEP_TICKS));
  require(sampled.step === STEP_MS && sampled.count === count && sampled.width === SIGNALS.length,
    "Unexpected MTS1 dimensions");
  for (let i = 0; i < count; i++) {
    require(equalRows(sampled.at(i * STEP_MS), ledger.rowAt(i * STEP_TICKS)),
      "MTS1 row " + i + " disagrees with exact events");
  }
  return {
    edits, ledger, sampled,
    bytes: { event: eventBytes.length, sampled: sampleBytes.length },
    policyAt(tick) {
      const current = { ...initial };
      for (const edit of edits) {
        if (edit.tick > tick) break;
        Object.assign(current, edit.patch);
      }
      return current;
    },
  };
}

export function openComparison(input) {
  const data = structuredClone(input);
  require(data && data.format === FORMAT && data.tickHz === HZ &&
    Object.keys(data).length === 5 && Array.isArray(data.branches) &&
    data.branches.length === 2 &&
    Number.isInteger(data.focus) && data.focus >= 1 && data.focus <= 1200,
  "Unsupported comparison package");
  const { initial, focus, branches } = data;
  const sides = branches.map(branch => openBranch(branch, initial));
  require(sides.every(side => side.ledger.trail(focus).length > 0),
    "Focused letter is missing");
  const [a, b] = sides;
  const length = Math.max(a.ledger.length, b.ledger.length);
  let eventDifference = null;
  for (let index = 0; index < length; index++) {
    const left = a.ledger.eventAt(index);
    const right = b.ledger.eventAt(index);
    if (!left || !right || Object.keys(left).some(key => left[key] !== right[key])) {
      eventDifference = {
        index, tick: Math.min(left?.tick ?? Infinity, right?.tick ?? Infinity), left, right,
      };
      break;
    }
  }
  const durationMs = Math.max(a.sampled.durationMs, b.sampled.durationMs);
  let sampleDifference = null;
  for (let ms = 0; ms <= durationMs; ms += STEP_MS) {
    const left = a.sampled.at(ms);
    const right = b.sampled.at(ms);
    if (!equalRows(left, right)) {
      sampleDifference = { ms, tick: ms / STEP_MS * STEP_TICKS, left, right };
      break;
    }
  }
  return { data, sides, focus, eventDifference, sampleDifference, durationMs };
}
