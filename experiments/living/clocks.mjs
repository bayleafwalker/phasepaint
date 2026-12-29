// Layered scene paths and ripple tables. QFP/LIFT keeps its own 384-slot table.
export const MAX_POSES = 4096;
const MAX_PERIOD = 0xffff_ffff;

function assertClock(clock) {
  if (!clock || typeof clock !== 'object' || Array.isArray(clock)) {
    throw new TypeError('clock must be an object');
  }
  if (!Number.isInteger(clock.period) || clock.period < 1 || clock.period > MAX_PERIOD) {
    throw new RangeError('clock.period must be an integer from 1 to 2^32-1');
  }
  if (!Number.isInteger(clock.offset) || clock.offset < 0 || clock.offset >= clock.period) {
    throw new RangeError('clock.offset must be an integer from 0 to period-1');
  }
}

function assertTick(t) {
  if (!Number.isSafeInteger(t) || t < 0) {
    throw new RangeError('t must be a nonnegative safe integer');
  }
}

/** Return a clock's local tick at absolute tick t without storing playback state. */
export function localTick(clock, t) {
  assertClock(clock);
  assertTick(t);
  // Reduce before adding so the result stays small even for very large absolute ticks.
  return ((t % clock.period) + clock.offset) % clock.period;
}

/** Select the pose covering this clock phase; poses are sampled evenly over one period. */
export function phase(clock, t, poses) {
  const tick = localTick(clock, t);
  if (!Array.isArray(poses) || poses.length < 1 || poses.length > MAX_POSES) {
    throw new RangeError(`poses must be a nonempty array of at most ${MAX_POSES} entries`);
  }
  return poses[Math.floor((tick * poses.length) / clock.period)];
}

/** Seek all clocks to t, returning local ticks keyed by clock id in scene order. */
export function clockTicks(clocks, t) {
  assertTick(t);
  if (!Array.isArray(clocks) || clocks.length > 64) {
    throw new RangeError('clocks must be an array of at most 64 entries');
  }
  const result = {};
  for (const clock of clocks) {
    assertClock(clock);
    if (typeof clock.id !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(clock.id)) {
      throw new TypeError('clock.id must be a lowercase slug');
    }
    if (Object.hasOwn(result, clock.id)) throw new TypeError(`duplicate clock id: ${clock.id}`);
    result[clock.id] = localTick(clock, t);
  }
  return result;
}
