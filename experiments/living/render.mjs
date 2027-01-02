import { validate } from './validate.mjs';
import { phaseIndex } from './phases.mjs';
import { sample } from './drivers.mjs';
import { material, rgba } from './materials.mjs';
import { translate } from './pose.mjs';
import { ripple } from './ripple.mjs';
import { composite } from './composite.mjs';
import { articulatedMask } from './articulated.mjs';
import { decodeCoverage, maskCoverage, placeCoverage } from './masks.mjs';

export const MAX_MASK_BYTES = 16_000_000;

// The procedural recipe runs during preparation. Sampling only indexes
// finite coverage tables. Cache cropped frames so still areas cost nothing.
const baked = new WeakMap();
export function prepare(scene) {
  validate(scene);
  for (const layer of scene.layers) if (layer.kind === 'ripple' && scene.version === 2) {
    const [, , width, height] = layer.rect;
    const signature = [width,height,layer.seed,layer.poses].join();
    if (baked.get(layer)?.signature === signature) continue;
    const local = {...layer,rect:[0,0,width,height]};
    const frames = Array.from({length:layer.poses},(_,i)=>ripple({width,height},local,i,layer.poses));
    baked.set(layer,{signature,frames});
  }
  return scene;
}

/** One prepared ripple pose as coverage of the layer's own rectangle. */
export const rippleFrame = (layer, index) => baked.get(layer).frames[index];

/** Render after an explicit prepare(scene) call, for bounded offline compilers. */
export function renderValidated(scene, t, solo = null, slot = phaseIndex) {
  const direct = typeof t === 'object' && t !== null && !Array.isArray(t);
  if (!direct && scene.version === 2) throw Error('Expected named phases');
  if (!direct && (!Number.isSafeInteger(t) || t < 0)) throw new RangeError('t must be a nonnegative safe integer');
  const phases = direct ? t : sample(scene,t);
  if (Object.keys(phases).length !== scene.clocks.length) throw Error('Phase count mismatch');
  for (const {id} of scene.clocks) {
    if (!Object.hasOwn(phases,id)) throw Error('Missing phase '+id);
    phaseIndex(phases[id],1);
  }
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
    } else if (layer.kind === 'mask') {
      mask = maskCoverage(scene, layer);
    } else {
      const clock = clocks.get(layer.clock);
      const turn = phases[layer.clock];
      if (layer.kind === 'ripple') {
        if (scene.version === 2) {
          const frames = baked.get(layer)?.frames;
          if (!frames) throw Error('Prepare the scene before sampling');
          mask = placeCoverage(scene,layer.rect,frames[slot(turn,layer.poses)]);
        } else {
          mask = ripple(scene,layer,phaseIndex(turn,clock.period),clock.period);
        }
      } else if (layer.kind === 'pose') {
        const index = slot(turn,layer.path.length);
        const source = layer.coverage
          ? placeCoverage(scene, layer.rect, decodeCoverage(layer.coverage, layer.rect[2], layer.rect[3], `${layer.id}.coverage`))
          : material(scene, layer);
        mask = translate(scene, layer, source, index);
      } else {
        const index = slot(turn,layer.joints[0].path.length);
        mask = articulatedMask(scene, layer, index);
      }
    }
    return { mask, color: rgba(layer.color) };
  });
  return composite(scene, composed);
}

/** Render named phase ratios. Version 1 accepts legacy ticks as well. */
export function render(scene, t, solo = null) {
  if (scene.version === 2 && (!t || typeof t !== 'object')) throw Error('Expected named phases');
  return renderValidated(prepare(scene), t, solo);
}

/** Render the previous tick as a 25% ghost over the current frame. */
export function renderOnion(scene, t, solo = null, prior = undefined) {
  prepare(scene);
  if (typeof t === 'object' && prior === undefined) throw Error('Supply previous phases for onion skin');
  const current = renderValidated(scene, t, solo);
  const previous = renderValidated(scene, prior ?? (t === 0 ? 0 : t - 1), solo);
  return blendOnion(current, previous);
}

/** Lay a quarter of the previous frame over the current one, in place. */
export function blendOnion(current, previous) {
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
