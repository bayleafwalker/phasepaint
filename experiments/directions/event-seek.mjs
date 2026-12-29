const PHASES = 384
const MAX_TICK = Number.MAX_SAFE_INTEGER
export const LONGFORM_CLOCKS = Object.freeze([97, 96, 156, 372, 913, 43200, 1036800])
export const LONGFORM_EVENT_CLOCKS = Object.freeze(LONGFORM_CLOCKS.filter(duration => duration >= 43200))

function validate(tick, durations) {
  if (!Number.isSafeInteger(tick) || tick < 0) throw new RangeError('tick must be a nonnegative safe integer')
  if (!durations.length || durations.some(d => !Number.isInteger(d) || d < 1 || d > 0xffffffff))
    throw new RangeError('durations must be positive 32-bit integers')
}

function ceilDiv(a, b) {
  return Math.floor((a + b - 1) / b)
}

/** Find the next scheduled 384-phase clock boundary after an absolute tick. */
export function nextClockBoundary(tick, durations) {
  validate(tick, durations)
  let next = Infinity
  for (const duration of durations) {
    const within = tick % duration
    // When a clock has fewer than 384 ticks per cycle, every tick changes phase.
    const delta = duration < PHASES
      ? 1
      : ceilDiv((Math.floor(within * PHASES / duration) + 1) * duration, PHASES) - within
    if (tick <= MAX_TICK - delta && delta < next - tick) next = tick + delta
  }
  return Number.isFinite(next) ? next : null
}

/** Find the previous scheduled 384-phase clock boundary before an absolute tick. */
export function previousClockBoundary(tick, durations) {
  validate(tick, durations)
  if (tick === 0) return null
  let previous = -1
  for (const duration of durations) {
    if (duration < PHASES) {
      previous = Math.max(previous, tick - 1)
      continue
    }
    const within = tick % duration
    const phase = Math.floor(within * PHASES / duration)
    const start = ceilDiv(phase * duration, PHASES)
    const distance = start < within
      ? within - start
      : phase > 0
        ? within - ceilDiv((phase - 1) * duration, PHASES)
        : within + duration - ceilDiv((PHASES - 1) * duration, PHASES)
    const candidate = tick - distance
    if (candidate >= 0 && candidate < tick && candidate > previous) previous = candidate
  }
  return previous < 0 ? null : previous
}
