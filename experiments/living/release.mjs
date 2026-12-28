import {profileFor,sample} from './drivers.mjs';
import { validate } from './validate.mjs';
import { pack, unpack } from './bundle.mjs';
import { render } from './render.mjs';

const LATE_SEEK = 1_000_000_000_000;

function replayTicks(scene) {
  const ticks = new Set([0, LATE_SEEK]);
  for (const clock of profileFor(scene).clocks) {
    const wrap = clock.period - clock.offset;
    for (const tick of [wrap - 1, wrap, wrap + 1]) {
      if (tick >= 0) ticks.add(tick);
    }
  }
  return [...ticks].sort((a, b) => a - b);
}

function equalPixels(left, right) {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false;
  return true;
}

/** Reopen a portable bundle and check deterministic pixel replay at wrap and late seeks. */
export async function verifyRelease(scene, bytes) {
  validate(scene);
  const reopened = await unpack(bytes);
  const ticks = replayTicks(scene);
  const frames = ticks.map(t => {
    const expected = render(scene, sample(scene,t));
    const actual = render(reopened, sample(reopened,t));
    if (!equalPixels(expected, actual)) throw new Error(`release replay pixels differ at tick ${t}`);
    return { tick: t, pixels: expected.length / 4, exact: true };
  });
  return { ok: true, frames };
}

/** Validate, package, reopen, and measure a scene for portable release. */
export async function release(scene) {
  validate(scene);
  const bytes = await pack(scene);
  const replay = await verifyRelease(scene, bytes);
  return {
    bundle: bytes,
    measurements: { bundleBytes: bytes.byteLength, frameCount: replay.frames.length, frames: replay.frames },
  };
}

/** Return a JSON-safe release record with the portable bundle encoded as base64. */
export async function releaseJson(scene) {
  const { bundle, measurements } = await release(scene);
  let binary = '';
  for (const byte of bundle) binary += String.fromCharCode(byte);
  return { bundleBase64: btoa(binary), measurements };
}
