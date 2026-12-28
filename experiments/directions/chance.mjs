import { mix32 } from './mix.mjs';

/** Stateless, seekable chance events. The same seed and tick always give the same result. */
const MAX_TICK = Number.MAX_SAFE_INTEGER;

function integer(value, name, min = 0, max = MAX_TICK) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer from ${min} to ${max}`);
  }
}

function hash(seed, tick) {
  // 32-bit avalanche over the absolute tick and UTF-16 seed. Keep this identical in browsers/Node.
  let seedHash = 0x811c9dc5;
  const s = String(seed);
  for (let i = 0; i < s.length; i++) {
    seedHash ^= s.charCodeAt(i);
    seedHash = Math.imul(seedHash, 0x01000193) >>> 0;
  }
  if (typeof tick !== 'bigint') integer(tick, 'tick');
  const value = BigInt(tick);
  if (value < 0n || value > 0xffff_ffff_ffff_ffffn) throw new RangeError('epoch outside u64');
  const lo = Number(value & 0xffff_ffffn) >>> 0;
  const hi = Number((value >> 32n) & 0xffff_ffffn) >>> 0;
  return mix32(mix32(seedHash, lo), hi);
}

/** Return true for a given tick with probability in [0,1], without advancing state. */
export function chance(seed, tick, probability) {
  if (typeof tick === 'bigint') {
    if (tick < 0n || tick > 0xffff_ffff_ffff_ffffn) throw new RangeError('tick outside u64');
  } else integer(tick, 'tick');
  if (typeof probability !== 'number' || !Number.isFinite(probability) || probability < 0 || probability > 1) {
    throw new RangeError('probability must be between 0 and 1');
  }
  if (probability === 0) return false;
  if (probability === 1) return true;
  return hash(seed, tick) / 0x1_0000_0000 < probability;
}

/** Chance on a repeating clock: each cycle has its own stable trial; offsets are explicit. */
export function periodicChance(seed, tick, period, probability, offset = 0) {
  if (typeof tick === 'bigint') {
    if (tick < 0n || tick > 0xffff_ffff_ffff_ffffn) throw new RangeError('tick outside u64');
  } else integer(tick, 'tick');
  integer(period, 'period', 1);
  integer(offset, 'offset', 0, period - 1);
  const cycle = (BigInt(tick) + BigInt(offset)) / BigInt(period);
  return chance(seed, cycle, probability);
}

export { hash as chanceHash };
