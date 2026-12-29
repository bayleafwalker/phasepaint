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

/** Prepare one shared scene with the real Lifeblood Wasm kernel. */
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
