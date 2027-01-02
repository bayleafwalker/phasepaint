import { decodeCoverage } from './masks.mjs';

const rotate = (turn, x, y) => {
  switch (turn & 3) {
    case 0: return [x, y];
    case 1: return [-y, x];
    case 2: return [-x, -y];
    default: return [y, -x];
  }
};

function jointTransforms(layer, poseIndex) {
  const transforms = new Map();
  for (const joint of layer.joints) {
    const [dx, dy, turn] = joint.path[poseIndex];
    const [rx, ry] = rotate(turn, joint.pivot[0], joint.pivot[1]);
    const localX = joint.pivot[0] + dx - rx;
    const localY = joint.pivot[1] + dy - ry;
    const parent = joint.parent === null ? null : transforms.get(joint.parent);
    if (!parent) {
      transforms.set(joint.id, { turn, x: localX, y: localY });
    } else {
      const [tx, ty] = rotate(parent.turn, localX, localY);
      transforms.set(joint.id, {
        turn: (parent.turn + turn) & 3,
        x: tx + parent.x,
        y: ty + parent.y,
      });
    }
  }
  return transforms;
}

/** Invert an already validated pose at one canvas pixel. Overlapping parts
 * share a coverage plane, so every covered source is relevant. */
export function articulatedSources(layer, poseIndex, x, y) {
  const transforms = jointTransforms(layer, poseIndex);
  const [baseX, baseY] = layer.rect;
  const sources = [];
  for (const part of layer.parts) {
    const transform = transforms.get(part.joint);
    const [u, v] = rotate(-transform.turn, x - baseX - transform.x, y - baseY - transform.y);
    const [left, top, width, height] = part.rect;
    const px = u - left, py = v - top;
    if (px < 0 || px >= width || py < 0 || py >= height) continue;
    const coverage = decodeCoverage(part.coverage, width, height, part.id);
    if (!coverage[py * width + px]) continue;
    sources.push({
      part: part.id, joint: part.joint, pixel: [baseX + u, baseY + v],
      local: [u || 0, v || 0], coveragePixel: [px || 0, py || 0]
    });
  }
  return sources;
}

/** Rasterize one exact articulated pose into a full-canvas binary coverage plane. */
export function articulatedMask(scene, layer, poseIndex) {
  if (!layer || layer.kind !== 'articulated' || !Array.isArray(layer.joints) || !Array.isArray(layer.parts)) {
    throw new TypeError('expected an articulated layer');
  }
  const poseCount = layer.joints[0]?.path?.length ?? 0;
  if (!Number.isSafeInteger(poseIndex) || poseIndex < 0 || poseIndex >= poseCount) {
    throw new RangeError('articulated pose index is out of range');
  }
  const transforms = jointTransforms(layer, poseIndex);
  const full = new Uint8Array(scene.width * scene.height);
  const [baseX, baseY] = layer.rect;
  for (const part of layer.parts) {
    const transform = transforms.get(part.joint);
    if (!transform) throw new TypeError(`part ${part.id} references an unknown joint`);
    const [left, top, width, height] = part.rect;
    const coverage = decodeCoverage(part.coverage, width, height, `${layer.id}.${part.id}.coverage`);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (coverage[y * width + x] === 0) continue;
      const [tx, ty] = rotate(transform.turn, left + x, top + y);
      const sceneX = baseX + transform.x + tx;
      const sceneY = baseY + transform.y + ty;
      if (sceneX < 0 || sceneY < 0 || sceneX >= scene.width || sceneY >= scene.height) {
        throw new RangeError(`articulated part ${part.id} moves outside the canvas`);
      }
      full[sceneY * scene.width + sceneX] = 255;
    }
  }
  return full;
}

/** Canvas addresses y*width+x that one validated pose covers, unsorted and
 * possibly repeated. Parts may lie far apart, so nothing is sized by them. */
export function articulatedAddresses(scene, layer, poseIndex) {
  const transforms = jointTransforms(layer, poseIndex);
  const [baseX, baseY] = layer.rect;
  const parts = layer.parts.map(part => ({part, coverage: decodeCoverage(part.coverage, part.rect[2], part.rect[3], part.id)}));
  const out = new Float64Array(parts.reduce((n, p) => n + p.coverage.length, 0));
  let used = 0;
  for (const {part, coverage} of parts) {
    const transform = transforms.get(part.joint);
    const [left, top, width, height] = part.rect;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (coverage[y * width + x] === 0) continue;
      const [tx, ty] = rotate(transform.turn, left + x, top + y);
      out[used++] = (baseY + transform.y + ty) * scene.width + baseX + transform.x + tx;
    }
  }
  return out.subarray(0, used);
}

/** Check one articulated pose without allocating a canvas-sized output mask. */
export function articulatedFits(scene, layer, poseIndex) {
  const transforms = jointTransforms(layer, poseIndex);
  const [baseX, baseY] = layer.rect;
  for (const part of layer.parts) {
    const transform = transforms.get(part.joint);
    const [left, top, width, height] = part.rect;
    const coverage = decodeCoverage(part.coverage, width, height, `${layer.id}.${part.id}.coverage`);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (coverage[y * width + x] === 0) continue;
      const [tx, ty] = rotate(transform.turn, left + x, top + y);
      const sceneX = baseX + transform.x + tx;
      const sceneY = baseY + transform.y + ty;
      if (sceneX < 0 || sceneY < 0 || sceneX >= scene.width || sceneY >= scene.height) return false;
    }
  }
  return true;
}

/** Return the half-open union of all occupied articulated poses in canvas coordinates. */
export function articulatedBounds(scene, layer) {
  const count = layer.joints[0].path.length;
  let left = scene.width, top = scene.height, right = -1, bottom = -1;
  const [baseX, baseY] = layer.rect;
  for (let pose = 0; pose < count; pose++) {
    const transforms = jointTransforms(layer, pose);
    for (const part of layer.parts) {
      const transform = transforms.get(part.joint);
      const [partX, partY, width, height] = part.rect;
      const coverage = decodeCoverage(part.coverage, width, height, `${layer.id}.${part.id}.coverage`);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        if (coverage[y * width + x] === 0) continue;
        const [tx, ty] = rotate(transform.turn, partX + x, partY + y);
        const sceneX = baseX + transform.x + tx;
        const sceneY = baseY + transform.y + ty;
        left = Math.min(left, sceneX); top = Math.min(top, sceneY);
        right = Math.max(right, sceneX + 1); bottom = Math.max(bottom, sceneY + 1);
      }
    }
  }
  return right < 0 ? null : [left, top, right, bottom];
}
