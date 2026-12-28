/**
 * Composite ordered full-canvas coverage masks with source-over alpha.
 * Layers are supplied back-to-front. Inputs are never modified; output is
 * straight RGBA in a Uint8ClampedArray.
 */
export function composite(scene, layers) {
  if (!scene || !Number.isSafeInteger(scene.width) || scene.width < 1
      || !Number.isSafeInteger(scene.height) || scene.height < 1
      || scene.width > 4096 || scene.height > 4096
      || scene.width * scene.height > 4194304) {
    throw new TypeError('expected a validated scene with bounded dimensions');
  }
  if (!Array.isArray(layers) || layers.length > 64) {
    throw new TypeError('layers must be an array of at most 64 items');
  }

  const pixels = scene.width * scene.height;
  for (const layer of layers) {
    if (!layer || !(layer.mask instanceof Uint8Array) || layer.mask.length !== pixels) {
      throw new TypeError('each layer mask must be a full-canvas Uint8Array');
    }
    if (!Array.isArray(layer.color) || layer.color.length !== 4
        || layer.color.some(channel => !Number.isInteger(channel) || channel < 0 || channel > 255)) {
      throw new TypeError('each layer color must be [r, g, b, a] bytes');
    }
  }

  const output = new Uint8ClampedArray(pixels * 4);
  for (let pixel = 0; pixel < pixels; pixel++) {
    let alpha = 0;
    let red = 0;
    let green = 0;
    let blue = 0;
    for (const { mask, color } of layers) {
      const sourceAlpha = (mask[pixel] / 255) * (color[3] / 255);
      if (sourceAlpha === 0) continue;
      const outAlpha = sourceAlpha + alpha * (1 - sourceAlpha);
      const retained = alpha * (1 - sourceAlpha);
      red = (color[0] * sourceAlpha + red * retained) / outAlpha;
      green = (color[1] * sourceAlpha + green * retained) / outAlpha;
      blue = (color[2] * sourceAlpha + blue * retained) / outAlpha;
      alpha = outAlpha;
    }
    const offset = pixel * 4;
    output[offset] = Math.round(red);
    output[offset + 1] = Math.round(green);
    output[offset + 2] = Math.round(blue);
    output[offset + 3] = Math.round(alpha * 255);
  }
  return output;
}
