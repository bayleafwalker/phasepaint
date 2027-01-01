import { lifeProfile } from '../../living/lifeblood.mjs';
import { driversFor } from '../../living/drivers.mjs';
import { compilePainting } from '../../living/lifeblood/painting.mjs';

/** Map a shared Unix wall-clock millisecond value onto an exact Lifeblood sample. */
export function wallSample(milliseconds, hz) {
  if (!Number.isSafeInteger(hz) || hz < 1 || hz > 1000) throw new RangeError('hz must be an integer from 1 to 1000');
  const ms = typeof milliseconds === 'bigint' ? milliseconds
    : Number.isSafeInteger(milliseconds) ? BigInt(milliseconds) : null;
  if (ms === null || ms < 0n) throw new RangeError('wall time must be a nonnegative millisecond value');
  return ms * BigInt(hz) / 1000n;
}

/** Apply a signed local clock offset without losing integer precision or crossing before Unix epoch. */
export function offsetWallSample(milliseconds, offsetMs, hz) {
  if (!Number.isSafeInteger(offsetMs)) throw new RangeError('clock offset must be a safe integer');
  const ms = typeof milliseconds === 'bigint' ? milliseconds
    : Number.isSafeInteger(milliseconds) ? BigInt(milliseconds) : null;
  if (ms === null || ms < 0n) throw new RangeError('wall time must be a nonnegative millisecond value');
  const adjusted = ms + BigInt(offsetMs);
  return wallSample(adjusted < 0n ? 0n : adjusted, hz);
}

/** Prepare one shared scene with the Phaseblood WebAssembly module. */
export function prepareHost(scene, runtime, hz) {
  const profile = lifeProfile(scene, driversFor(scene), hz);
  const paint = compilePainting(scene, runtime.module);
  if (!paint) throw new RangeError(`scene ${scene.id} exceeds the Lifeblood painting budget`);
  return { scene, runtime, profile, paint };
}

export function frameHash(bytes) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of bytes) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  return hash.toString(16).padStart(16, '0');
}

/** Compute a stateless wall-clock frame; the caller owns presentation and refresh cadence. */
export function wallFrame(host, milliseconds) {
  const sample = wallSample(milliseconds, host.profile.hz);
  const phases = host.runtime.sample(host.profile.clocks, sample);
  const rgba = new Uint8ClampedArray(host.paint(phases));
  return { sample, phases, rgba, hash: frameHash(rgba) };
}

// External drivers replace only the requested slots. Unbound clocks retain
// the exact modulus, increment and initial residue from the compiled pack.
export function phaseInputs(names, overrides) {
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides) ||
      ![null, Object.prototype].includes(Object.getPrototypeOf(overrides)))
    throw TypeError('Expected named phases');
  const result = {};
  for (const [id,pair] of Object.entries(overrides)) {
    if (!names.includes(id)) throw Error('Unknown clock '+id);
    if (!Array.isArray(pair) || pair.length !== 2 ||
        ![pair[0],pair[1]].every(v => typeof v === 'bigint' || Number.isSafeInteger(v)))
      throw TypeError(id+' requires two exact integers');
    let [n,d] = pair.map(BigInt);
    if (d <= 0n) throw RangeError(id+' needs a positive denominator');
    n = (n%d+d)%d;
    let a=n,b=d;
    while(b) [a,b]=[b,a%b];
    if (d/a>0xffffffffn) throw RangeError(id+' denominator exceeds u32 after reduction');
    result[id]=[n/a,d/a];
  }
  return result;
}

export function parseInputs(text) {
  const values = {};
  if (!text.trim()) return values;
  for (const item of text.trim().split(/[,\s]+/)) {
    const m=/^([a-z][a-z0-9-]{0,47}):(-?\d{1,40})\/(\d{1,40})$/.exec(item);
    if (!m || Object.hasOwn(values,m[1])) throw Error('Use clock:numerator/denominator once per clock');
    values[m[1]]=[BigInt(m[2]),BigInt(m[3])];
  }
  return values;
}
