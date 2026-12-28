const MAX_PERIOD = 0xffff_ffff;
const DEFAULT_MARKER_LIMIT = 256;

function assertTick(t, name = 't') {
  if (!Number.isSafeInteger(t) || t < 0) {
    throw new RangeError(`${name} must be a nonnegative safe integer`);
  }
}

function eventSchedule(scene) {
  if (!scene || !Array.isArray(scene.clocks) || !Array.isArray(scene.events)) {
    throw new TypeError('scene must contain clocks and events arrays');
  }
  if (scene.clocks.length > 64 || scene.events.length > 64) {
    throw new RangeError('scene may contain at most 64 clocks and events');
  }

  const clocks = new Map();
  for (const clock of scene.clocks) {
    if (!clock || typeof clock.id !== 'string' ||
        !Number.isInteger(clock.period) || clock.period < 1 || clock.period > MAX_PERIOD ||
        !Number.isInteger(clock.offset) || clock.offset < 0 || clock.offset >= clock.period) {
      throw new RangeError('each clock must have a valid id, period, and offset');
    }
    if (clocks.has(clock.id)) throw new TypeError(`duplicate clock id: ${clock.id}`);
    clocks.set(clock.id, clock);
  }

  return scene.events.map((event) => {
    if (!event || typeof event.id !== 'string' || typeof event.clock !== 'string') {
      throw new TypeError('each event must have string id and clock fields');
    }
    const clock = clocks.get(event.clock);
    if (!clock) throw new TypeError(`event ${event.id} references an unknown clock`);
    if (!Number.isInteger(event.tick) || event.tick < 0 || event.tick >= clock.period) {
      throw new RangeError(`event ${event.id} tick must be within its clock period`);
    }
    // The first absolute tick whose local clock phase equals event.tick.
    const first = (event.tick - clock.offset + clock.period) % clock.period;
    return { id: event.id, period: clock.period, first };
  });
}

/** Count each event's occurrences from absolute tick zero through t, inclusive. */
export function snapshot(scene, t) {
  assertTick(t);
  const result = {};
  for (const event of eventSchedule(scene)) {
    const count = t < event.first ? 0 : Math.floor((t - event.first) / event.period) + 1;
    if (!Number.isSafeInteger(count)) throw new RangeError(`event ${event.id} occurrence count exceeds safe integer range`);
    Object.defineProperty(result, event.id, {
      value: count,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return result;
}

/** List event markers in (fromTick, toTick], capped to keep output bounded. */
export function markers(scene, fromTick, toTick, limit = DEFAULT_MARKER_LIMIT) {
  assertTick(fromTick, 'fromTick');
  assertTick(toTick, 'toTick');
  if (toTick < fromTick) throw new RangeError('toTick must be at least fromTick');
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > 4096) {
    throw new RangeError('limit must be an integer from 0 to 4096');
  }

  const schedule = eventSchedule(scene);
  const next = schedule.map((event) => {
    const phaseAtFrom = ((fromTick % event.period) - (event.first % event.period) + event.period) % event.period;
    const delta = event.period - phaseAtFrom;
    return fromTick > Number.MAX_SAFE_INTEGER - delta ? null : fromTick + delta;
  });
  const result = [];
  while (result.length < limit) {
    let chosen = -1;
    for (let i = 0; i < next.length; i++) {
      if (next[i] !== null && next[i] <= toTick &&
          (chosen < 0 || next[i] < next[chosen])) chosen = i;
    }
    if (chosen < 0) break;
    result.push({ id: schedule[chosen].id, tick: next[chosen] });
    const current = next[chosen];
    next[chosen] = current > Number.MAX_SAFE_INTEGER - schedule[chosen].period
      ? null : current + schedule[chosen].period;
  }
  return result;
}
