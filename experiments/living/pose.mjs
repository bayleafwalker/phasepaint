/**
 * Translate a full-canvas coverage mask by one pose path entry.
 * The scene and layer are expected to have passed validate(); mask is a
 * full-canvas row-major Uint8Array. Throws when the selected rect would clip.
 */
export function translate(scene, layer, mask, index) {
  if (!scene || !Number.isSafeInteger(scene.width) || !Number.isSafeInteger(scene.height)) {
    throw new TypeError('expected a validated scene');
  }
  if (!layer || layer.kind !== 'pose' || !Array.isArray(layer.rect) || !Array.isArray(layer.path)) {
    throw new TypeError('expected a pose layer');
  }
  const pixels = scene.width * scene.height;
  if (!(mask instanceof Uint8Array) || mask.length !== pixels) {
    throw new TypeError('mask must be a full-canvas Uint8Array');
  }
  if (!Number.isSafeInteger(index) || index < 0 || index >= layer.path.length) {
    throw new RangeError('path index is out of range');
  }
  const [left, top, rectWidth, rectHeight] = layer.rect;
  const [dx, dy] = layer.path[index];
  const x = left + dx;
  const y = top + dy;
  if (x < 0 || y < 0 || x + rectWidth > scene.width || y + rectHeight > scene.height) {
    throw new RangeError('translated rect clips the canvas');
  }

  const translated = new Uint8Array(pixels);
  for (let sourceY = 0; sourceY < scene.height; sourceY++) {
    const targetY = sourceY + dy;
    if (targetY < 0 || targetY >= scene.height) continue;
    for (let sourceX = 0; sourceX < scene.width; sourceX++) {
      const value = mask[sourceY * scene.width + sourceX];
      if (value === 0) continue;
      const targetX = sourceX + dx;
      if (targetX < 0 || targetX >= scene.width) throw new RangeError('translated mask clips the canvas');
      translated[targetY * scene.width + targetX] = value;
    }
  }
  return translated;
}

/**
 * Compile a 384-entry source-sampling LIFT table for a pose path.
 * Entry i is -(dx + dy * canvasWidth); unused entries are zero.
 * This is a linear index delta only: callers must still handle x row edges
 * and the pose rect bounds. It does not encode masks, clipping, or phase timing.
 */
export function compileLift(scene, layer) {
  if (!scene || !Number.isSafeInteger(scene.width) || !Number.isSafeInteger(scene.height)) {
    throw new TypeError('expected a validated scene');
  }
  if (!layer || layer.kind !== 'pose' || !Array.isArray(layer.path) || layer.path.length > 384) {
    throw new TypeError('expected a pose layer with at most 384 path entries');
  }
  const table = new Int32Array(384);
  for (let i = 0; i < layer.path.length; i++) {
    const [dx, dy] = layer.path[i];
    const offset = -dx - dy * scene.width;
    if (!Number.isInteger(offset) || offset < -2147483648 || offset > 2147483647) {
      throw new RangeError('LIFT offset does not fit Int32');
    }
    table[i] = offset;
  }
  return table;
}
