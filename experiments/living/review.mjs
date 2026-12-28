import {profileFor,sample} from './drivers.mjs';
import { prepare, renderValidated } from './render.mjs';

function frameAt(scene,t,solo){
  return renderValidated(scene,sample(scene,t),solo)
}

const MAX_LANDMARKS = 4096;
const MAX_REPORT_WORK = 64_000_000;

function fail(index, detail) {
  throw new Error(`landmarks[${index}]: ${detail}`);
}

/** Compare bounded exact RGBA landmarks against rendered scene frames. */
export function review(scene, landmarks) {
  prepare(scene);
  if (!Array.isArray(landmarks)) throw new TypeError('landmarks must be an array');
  if (landmarks.length > MAX_LANDMARKS) {
    throw new RangeError(`landmarks may contain at most ${MAX_LANDMARKS} items`);
  }

  const frames = new Map();
  for (let i = 0; i < landmarks.length; i++) {
    const landmark = landmarks[i];
    const field = `landmarks[${i}]`;
    if (landmark === null || typeof landmark !== 'object' || Array.isArray(landmark)) fail(i, 'must be an object');
    const keys = Object.keys(landmark).sort();
    if (keys.length !== 4 || keys[0] !== 'rgba' || keys[1] !== 't' || keys[2] !== 'x' || keys[3] !== 'y') {
      fail(i, 'must have exactly these keys: rgba, t, x, y');
    }
    if (!Number.isSafeInteger(landmark.t) || landmark.t < 0) fail(i, 't must be a nonnegative safe integer');
    if (!Number.isSafeInteger(landmark.x) || landmark.x < 0 || landmark.x >= scene.width) fail(i, 'x is outside the scene');
    if (!Number.isSafeInteger(landmark.y) || landmark.y < 0 || landmark.y >= scene.height) fail(i, 'y is outside the scene');
    if (!Array.isArray(landmark.rgba) || landmark.rgba.length !== 4 || landmark.rgba.some(channel => !Number.isInteger(channel) || channel < 0 || channel > 255)) {
      fail(i, 'rgba must contain four integer channels from 0 to 255');
    }

    let frame = frames.get(landmark.t);
    if (!frame) {
      frame = frameAt(scene, landmark.t);
      frames.clear();
      frames.set(landmark.t, frame);
    }
    const offset = (landmark.y * scene.width + landmark.x) * 4;
    const actual = Array.from(frame.subarray(offset, offset + 4));
    if (actual.some((channel, index) => channel !== landmark.rgba[index])) {
      throw new Error(`${field} at (t=${landmark.t}, x=${landmark.x}, y=${landmark.y}): expected [${landmark.rgba.join(', ')}], got [${actual.join(', ')}]`);
    }
  }
  return { ok: true, checked: landmarks.length };
}

function pixelStats(frame, width, height) {
  let area = 0, x0 = width, y0 = height, x1 = -1, y1 = -1, sx = 0, sy = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (frame[(y * width + x) * 4 + 3] === 0) continue;
      area++;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y);
      x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      sx += x; sy += y;
    }
  }
  return { area, bounds: area ? [x0, y0, x1 + 1, y1 + 1] : null,
    centroid: area ? [sx / area, sy / area] : null };
}

function layerTicks(scene, layer) {
  if (layer.kind === 'plate' || layer.kind === 'mask') return [0];
  const clock = scene.clocks.find(item => item.id === layer.clock);
  const states = layer.kind === 'pose' ? layer.path.length
    : layer.kind === 'articulated' ? layer.joints[0].path.length : Math.min(clock.period, 16);
  const ticks = new Set([0]);
  for (let state = 0; state < states; state++) {
    const local = layer.kind === 'pose' || layer.kind === 'articulated'
      ? Math.ceil(state * clock.period / states)
      : Math.floor(state * clock.period / states);
    ticks.add((local - clock.offset + clock.period) % clock.period);
  }
  return [...ticks].sort((a, b) => a - b);
}

function samePixels(left, right) {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false;
  return true;
}

function sameValue(left, right) {
  const normalize = value => Array.isArray(value) ? value.map(normalize)
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, normalize(value[key])])) : value;
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
}

/**
 * Produce a bounded scene-level report from isolated layer renders. Bounds use
 * half-open [left, top, right, bottom] coordinates. `direction` is the
 * first-to-last sampled coverage-centroid displacement in canvas pixels.
 */
export function reviewReport(scene, expectations = []) {
  prepare(scene);
  if (!Array.isArray(expectations) || expectations.length > scene.layers.length) {
    throw new TypeError('expectations must be an array with at most one entry per layer');
  }
  const pixels = scene.width * scene.height;
  if(scene.version===2)scene={...scene,clocks:profileFor(scene).clocks};
  const samples = scene.layers.map(layer => layerTicks(scene, layer));
  const animated = scene.layers.filter(layer => layer.kind !== 'plate' && layer.kind !== 'mask').length;
  const work = pixels * (scene.layers.length + 4 * animated + samples.reduce((sum, ticks) => sum + ticks.length, 0));
  if (work > MAX_REPORT_WORK) throw new RangeError(`review report exceeds ${MAX_REPORT_WORK} pixel-layer samples`);

  const reports = [];
  for (let i = 0; i < scene.layers.length; i++) {
    const layer = scene.layers[i];
    const clock = layer.kind === 'plate' || layer.kind === 'mask' ? null : scene.clocks.find(item => item.id === layer.clock);
    const measured = samples[i].map(tick => ({ tick, stats: pixelStats(frameAt(scene, tick, layer.id), scene.width, scene.height) }));
    const areas = measured.map(sample => sample.stats.area);
    const boxes = measured.map(sample => sample.stats.bounds).filter(Boolean);
    const bounds = boxes.length ? [
      Math.min(...boxes.map(box => box[0])), Math.min(...boxes.map(box => box[1])),
      Math.max(...boxes.map(box => box[2])), Math.max(...boxes.map(box => box[3])),
    ] : null;
    const first = measured[0]?.stats.centroid;
    const last = measured.at(-1)?.stats.centroid;
    const closure = clock ? samePixels(frameAt(scene, 0, layer.id), frameAt(scene, clock.period, layer.id)) : true;
    let wrapDirection = [0, 0];
    if (clock) {
      const beforeWrap = (clock.period - clock.offset - 1 + clock.period) % clock.period;
      const before = pixelStats(frameAt(scene, beforeWrap, layer.id), scene.width, scene.height).centroid;
      const after = pixelStats(frameAt(scene, beforeWrap + 1, layer.id), scene.width, scene.height).centroid;
      if (before && after) wrapDirection = [after[0] - before[0], after[1] - before[1]];
    }
    const [red, green, blue] = [layer.color.slice(1, 3), layer.color.slice(3, 5), layer.color.slice(5, 7)].map(x => parseInt(x, 16));
    const luminance = .2126 * red + .7152 * green + .0722 * blue;
    reports.push({
      id: layer.id,
      kind: layer.kind,
      declaredBounds: [layer.rect[0], layer.rect[1], layer.rect[0] + layer.rect[2], layer.rect[1] + layer.rect[3]],
      sampledBounds: bounds,
      coveragePixels: { min: Math.min(...areas), max: Math.max(...areas) },
      rigid: layer.kind === 'pose' ? new Set(areas).size === 1 : null,
      articulation: layer.kind === 'articulated'
        ? { joints: layer.joints.length, parts: layer.parts.length, poses: layer.joints[0].path.length }
        : null,
      direction: first && last ? [last[0] - first[0], last[1] - first[1]] : [0, 0],
      wrapDirection,
      phase: clock ? { clock: clock.id, period: clock.period, offset: clock.offset, samples: measured.length } : null,
      luminousPixels: luminance >= 128 ? { min: Math.min(...areas), max: Math.max(...areas) } : { min: 0, max: 0 },
      loopClosed: closure,
      sampleTicks: measured.map(sample => sample.tick),
    });
  }

  // At tick zero, the last covering layer owns each visible pixel. This
  // reports actual layer order and overlap without confusing it with bounds.
  const masks = scene.layers.map(layer => frameAt(scene, 0, layer.id));
  const covered = new Array(scene.layers.length).fill(0);
  const visible = new Array(scene.layers.length).fill(0);
  for (let pixel = 0; pixel < pixels; pixel++) {
    let owner = -1;
    for (let layer = 0; layer < masks.length; layer++) {
      if (masks[layer][pixel * 4 + 3] !== 0) { covered[layer]++; owner = layer; }
    }
    if (owner >= 0) visible[owner]++;
  }
  reports.forEach((item, index) => {
    item.occlusionAtTick0 = { covered: covered[index], visible: visible[index], occluded: covered[index] - visible[index] };
  });
  for (let i = 0; i < expectations.length; i++) {
    const expected = expectations[i];
    if (!expected || typeof expected !== 'object' || Array.isArray(expected) || typeof expected.id !== 'string') {
      throw new TypeError(`expectations[${i}] must name a layer`);
    }
    const actual = reports.find(item => item.id === expected.id);
    if (!actual) throw new RangeError(`expectations[${i}].id references unknown layer ${expected.id}`);
    for (const key of ['sampledBounds', 'rigid', 'articulation', 'direction', 'wrapDirection', 'phase', 'luminousPixels', 'loopClosed', 'occlusionAtTick0']) {
      if (!Object.hasOwn(expected, key)) continue;
      if (sameValue(actual[key], expected[key])) continue;
      const layerIndex = scene.layers.findIndex(layer => layer.id === expected.id);
      const clock = scene.layers[layerIndex].kind === 'plate' || scene.layers[layerIndex].kind === 'mask'
        ? null : scene.clocks.find(item => item.id === scene.layers[layerIndex].clock);
      const sampleTick = key === 'direction' ? samples[layerIndex].at(-1) : null;
      const wrapTick = clock ? (clock.period - clock.offset - 1 + clock.period) % clock.period + 1 : 0;
      const tick = key === 'occlusionAtTick0' ? 0 : key === 'wrapDirection' ? wrapTick : sampleTick ?? 0;
      const centroid = key === 'direction' ? pixelStats(frameAt(scene, sampleTick, expected.id), scene.width, scene.height).centroid
        : key === 'wrapDirection' ? pixelStats(frameAt(scene, tick, expected.id), scene.width, scene.height).centroid : null;
      const point = centroid ? `, x=${centroid[0].toFixed(2)}, y=${centroid[1].toFixed(2)}` : '';
      throw new Error(`layers[${expected.id}].${key} at t=${tick}${point}: expected ${JSON.stringify(expected[key])}, got ${JSON.stringify(actual[key])}`);
    }
  }
  return { ok: reports.every(item => item.loopClosed && (item.rigid !== false)), layers: reports };
}
