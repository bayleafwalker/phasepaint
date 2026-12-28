export function rgba(hex) {
  if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) throw new TypeError('expected #RRGGBB');
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255];
}

export function material(scene, layer) {
  const { width, height } = scene;
  const [left, top, rectWidth, rectHeight] = layer.rect;
  const mask = new Uint8Array(width * height);
  for (let y = top; y < top + rectHeight; y++) mask.fill(255, y * width + left, y * width + left + rectWidth);
  return mask;
}

// First-seen palette order; each mask is a full-size, binary coverage plane.
export function indexed(image) {
  const { width, height, data } = image;
  const pixels = width * height;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || pixels > 4194304 || !data || data.length !== pixels * 4) {
    throw new TypeError('expected bounded RGBA image');
  }
  const palette = new Map();
  const colors = [];
  const indices = new Uint8Array(pixels);
  for (let p = 0; p < pixels; p++) {
    const i = p * 4;
    if (data[i + 3] !== 255) throw new TypeError('image must be opaque');
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    let index = palette.get(key);
    if (index === undefined) {
      if (colors.length === 256) throw new RangeError('image has more than 256 colors');
      index = colors.length;
      palette.set(key, index);
      colors.push([data[i], data[i + 1], data[i + 2], 255]);
    }
    indices[p] = index;
  }
  if (colors.length * pixels > 16777216) throw new RangeError("mask memory limit exceeded");
  const masks = colors.map(() => new Uint8Array(pixels));
  for (let p = 0; p < pixels; p++) masks[indices[p]][p] = 255;
  return { colors, masks };
}
