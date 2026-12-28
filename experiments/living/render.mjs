import { validate } from './validate.mjs';
import { localTick } from './clocks.mjs';
import { material, rgba } from './materials.mjs';
import { translate } from './pose.mjs';
import { ripple } from './ripple.mjs';
import { composite } from './composite.mjs';

const MAX_MASK_BYTES = 16_000_000;

function renderValidated(scene, t, solo) {
  if (!Number.isSafeInteger(t) || t < 0) throw new RangeError('t must be a nonnegative safe integer');
  if (solo !== null && (typeof solo !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(solo))) {
    throw new TypeError('solo must be null or a layer id');
  }
  const selected = solo === null ? scene.layers : scene.layers.filter(layer => layer.id === solo);
  if (solo !== null && selected.length === 0) throw new RangeError(`unknown layer id: ${solo}`);

  const pixels = scene.width * scene.height;
  if (pixels * selected.length > MAX_MASK_BYTES) {
    throw new RangeError('render exceeds the 16 MiB coverage-mask budget');
  }
  const clocks = new Map(scene.clocks.map(clock => [clock.id, clock]));
  const composed = selected.map(layer => {
    let mask;
    if (layer.kind === 'plate') {
      mask = material(scene, layer);
    } else {
      const clock = clocks.get(layer.clock);
      const tick = localTick(clock, t);
      if (layer.kind === 'ripple') {
        mask = ripple(scene, layer, tick, clock.period);
      } else {
        const index = Math.floor((tick * layer.path.length) / clock.period);
        mask = translate(scene, layer, material(scene, layer), index);
      }
    }
    return { mask, color: rgba(layer.color) };
  });
  return composite(scene, composed);
}

/** Render a validated scene at absolute tick t into straight RGBA pixels. */
export function render(scene, t, solo = null) {
  validate(scene);
  return renderValidated(scene, t, solo);
}

/** Render the previous tick as a 25% ghost over the current frame. */
export function renderOnion(scene, t, solo = null) {
  validate(scene);
  if (!Number.isSafeInteger(t) || t < 0) throw new RangeError('t must be a nonnegative safe integer');
  const current = renderValidated(scene, t, solo);
  const previous = renderValidated(scene, t === 0 ? 0 : t - 1, solo);
  for (let i = 0; i < current.length; i += 4) {
    const sourceAlpha = (previous[i + 3] / 255) * 0.25;
    const destAlpha = current[i + 3] / 255;
    const outAlpha = sourceAlpha + destAlpha * (1 - sourceAlpha);
    if (outAlpha === 0) continue;
    const retained = destAlpha * (1 - sourceAlpha);
    for (let channel = 0; channel < 3; channel++) {
      current[i + channel] = Math.round((previous[i + channel] * sourceAlpha + current[i + channel] * retained) / outAlpha);
    }
    current[i + 3] = Math.round(outAlpha * 255);
  }
  return current;
}
