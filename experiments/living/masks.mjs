/** Decode canonical base64 binary coverage into exact 0/255 row-major bytes. */
export function decodeCoverage(encoded, width, height, field = 'coverage') {
  if (typeof encoded !== 'string') throw new TypeError(`${field} must be a base64 string`);
  const size = width * height;
  if (!Number.isSafeInteger(size) || size < 1 || size > 4_194_304) {
    throw new RangeError(`${field} dimensions must contain 1 to 4194304 pixels`);
  }
  if (encoded.length !== 4 * Math.ceil(size / 3)) throw new RangeError(`${field} has the wrong encoded length`);
  let binary;
  try { binary = atob(encoded); } catch { throw new TypeError(`${field} is not valid base64`); }
  if (binary.length !== size) throw new RangeError(`${field} has the wrong decoded length`);
  const bytes = new Uint8Array(size);
  let covered = false;
  for (let i = 0; i < size; i++) {
    const value = binary.charCodeAt(i);
    if (value !== 0 && value !== 255) throw new TypeError(`${field}[${i}] must be 0 or 255`);
    bytes[i] = value;
    covered ||= value === 255;
  }
  if (btoa(binary) !== encoded) throw new TypeError(`${field} must use canonical base64`);
  if (!covered) throw new RangeError(`${field} must cover at least one pixel`);
  return bytes;
}

/** Expand a cropped exact mask into a full-canvas coverage plane. */
export function placeCoverage(scene, rect, cropped) {
  const [left, top, width, height] = rect;
  if (!(cropped instanceof Uint8Array) || cropped.length !== width * height) {
    throw new TypeError('cropped coverage does not match rect dimensions');
  }
  const full = new Uint8Array(scene.width * scene.height);
  for (let y = 0; y < height; y++) {
    full.set(cropped.subarray(y * width, (y + 1) * width), (top + y) * scene.width + left);
  }
  return full;
}

/** Expand the static mask layer's crop into a full-canvas binary plane. */
export function maskCoverage(scene, layer) {
  const [, , width, height] = layer.rect;
  return placeCoverage(scene, layer.rect, decodeCoverage(layer.coverage, width, height, `${layer.id}.coverage`));
}
