const CYCLE_STEPS = 16;

function finiteInteger(value, name, minimum, maximum = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(`${name} must be an integer from ${minimum} to ${maximum}`);
  }
}

function seedUnit(seed, salt) {
  // A small integer mixer keeps the recipe reproducible across JS engines.
  let value = (seed ^ salt) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d) >>> 0;
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b) >>> 0;
  value = (value ^ (value >>> 16)) >>> 0;
  return value / 0x1_0000_0000;
}

/**
 * Render seeded ripple coverage into a full-canvas binary mask.
 * localTick is interpreted in the supplied period, so seeking has no state.
 */
export function ripple(scene, layer, localTick, period) {
  if (!scene || !Number.isSafeInteger(scene.width) || !Number.isSafeInteger(scene.height) ||
      scene.width < 1 || scene.height < 1 || scene.width * scene.height > 4_194_304) {
    throw new TypeError('scene must have bounded positive integer dimensions');
  }
  if (!layer || !Array.isArray(layer.rect) || layer.rect.length !== 4) {
    throw new TypeError('layer.rect must be [left, top, width, height]');
  }
  const [left, top, width, height] = layer.rect;
  finiteInteger(left, 'rect.left', 0);
  finiteInteger(top, 'rect.top', 0);
  finiteInteger(width, 'rect.width', 1, 1_048_576);
  finiteInteger(height, 'rect.height', 1, 1_048_576);
  if (left + width > scene.width || top + height > scene.height) throw new RangeError('layer.rect is outside scene');
  finiteInteger(layer.seed, 'layer.seed', 0, 0xffff_ffff);
  finiteInteger(period, 'period', 1, 0xffff_ffff);
  finiteInteger(localTick, 'localTick', 0, period - 1);

  const coverage = new Uint8Array(scene.width * scene.height);
  const phase = (localTick / period) * Math.PI * 2;
  const seed = layer.seed >>> 0;
  const phaseA = seedUnit(seed, 0x9e3779b9) * Math.PI * 2;
  const phaseB = seedUnit(seed, 0x85ebca6b) * Math.PI * 2;
  const frequency = 1.25 + seedUnit(seed, 0xc2b2ae35) * 1.25;
  const verticalScale = 1.4 + seedUnit(seed, 0x27d4eb2f) * 1.8;
  const cutoff = 0.16 + seedUnit(seed, 0x165667b1) * 0.12;

  for (let y = 0; y < height; y++) {
    const ny = (y + 0.5) / height;
    for (let x = 0; x < width; x++) {
      const nx = (x + 0.5) / width;
      const wave = Math.sin(nx * Math.PI * 2 * frequency - phase + phaseA + Math.sin(ny * Math.PI * verticalScale + phaseB) * 0.72)
        + 0.34 * Math.sin(nx * Math.PI * 2 * (frequency * 0.53 + 0.31) + phase * 2 + phaseB + ny * 5.2);
      if (wave > cutoff) coverage[(top + y) * scene.width + left + x] = 255;
    }
  }
  return coverage;
}

/** Bake the ordinary palette's compact, reusable 16-phase ripple cycle. */
export function bakeRippleCycle(scene, layer) {
  return Array.from({ length: CYCLE_STEPS }, (_, step) => ripple(scene, layer, step, CYCLE_STEPS));
}
