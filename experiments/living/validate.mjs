import { MAX_POSES } from './clocks.mjs';
import { articulatedFits } from './articulated.mjs';
import { decodeCoverage } from './masks.mjs';

const fail = (field, message) => { throw new Error(`${field}: ${message}`); };
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exactKeys = (value, keys, field) => {
  if (!isRecord(value)) fail(field, 'must be an object');
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, i) => key !== expected[i])) {
    fail(field, `must have exactly these keys: ${expected.join(', ')}`);
  }
};
const integer = (value, min, max, field) => {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail(field, `must be an integer from ${min} to ${max}`);
};
const slug = (value, field) => {
  if (typeof value !== 'string' || value.length > 48 || !/^[a-z][a-z0-9-]*$/.test(value)) {
    fail(field, 'must be a lowercase slug of 1 to 48 characters starting with a letter');
  }
};

/** Validate a bounded living-scene JSON value. Returns the same value on success. */
export function validate(scene) {
  if (!isRecord(scene)) fail('scene', 'must be an object');
  integer(scene.version, 1, 2, 'version');
  const phaseSchema = scene.version === 2;
  exactKeys(scene, phaseSchema
    ? ['version', 'id', 'width', 'height', 'clocks', 'layers', 'events']
    : ['version', 'id', 'width', 'height', 'hz', 'clocks', 'layers', 'events'], 'scene');
  slug(scene.id, 'id');
  // Version 2 compiles to spans, so its canvas is bounded only by u32 addresses.
  const edge = phaseSchema ? 1048576 : 4096, area = phaseSchema ? 4294967295 : 4194304;
  integer(scene.width, 1, edge, 'width');
  integer(scene.height, 1, edge, 'height');
  if (scene.width * scene.height > area) fail('width/height', `canvas may contain at most ${area} pixels`);
  if (!phaseSchema) integer(scene.hz, 1, 240, 'hz');
  for (const [name, value] of [['clocks', scene.clocks], ['layers', scene.layers], ['events', scene.events]]) {
    if (!Array.isArray(value)) fail(name, 'must be an array');
    if (value.length > 64) fail(name, 'may contain at most 64 items');
  }

  const clocks = new Set();
  scene.clocks.forEach((clock, i) => {
    const field = `clocks[${i}]`;
    exactKeys(clock, phaseSchema ? ['id'] : ['id', 'period', 'offset'], field);
    slug(clock.id, `${field}.id`);
    if (clocks.has(clock.id)) fail(`${field}.id`, 'must be unique');
    clocks.add(clock.id);
    if (!phaseSchema) {
      integer(clock.period, 1, 4294967295, `${field}.period`);
      integer(clock.offset, 0, clock.period - 1, `${field}.offset`);
    }
  });

  const layers = new Set();
  let maskBytes = 0, rippleBytes = 0;
  let articulationWork = 0;
  scene.layers.forEach((layer, i) => {
    const field = `layers[${i}]`;
    if (!isRecord(layer)) fail(field, 'must be an object');
    const kind = layer.kind;
    const keys = kind === 'plate' ? ['id', 'kind', 'color', 'rect']
      : kind === 'mask' ? ['id', 'kind', 'color', 'rect', 'coverage']
      : kind === 'ripple' ? (phaseSchema
        ? ['id', 'kind', 'color', 'rect', 'clock', 'seed', 'poses']
        : ['id', 'kind', 'color', 'rect', 'clock', 'seed'])
        : kind === 'pose' ? (Object.hasOwn(layer, 'coverage')
          ? ['id', 'kind', 'color', 'rect', 'clock', 'path', 'coverage']
          : ['id', 'kind', 'color', 'rect', 'clock', 'path'])
          : kind === 'articulated' ? ['id', 'kind', 'color', 'rect', 'clock', 'joints', 'parts'] : null;
    if (!keys) fail(`${field}.kind`, 'must be plate, mask, ripple, pose, or articulated');
    if (kind !== 'articulated') exactKeys(layer, keys, field);
    slug(layer.id, `${field}.id`);
    if (layers.has(layer.id)) fail(`${field}.id`, 'must be unique');
    layers.add(layer.id);
    if (typeof layer.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(layer.color)) fail(`${field}.color`, 'must be #RRGGBB');
    if (!Array.isArray(layer.rect) || layer.rect.length !== 4) fail(`${field}.rect`, 'must be [left, top, width, height]');
    const [left, top, width, height] = layer.rect;
    integer(left, 0, scene.width - 1, `${field}.rect[0]`);
    integer(top, 0, scene.height - 1, `${field}.rect[1]`);
    integer(width, 1, scene.width, `${field}.rect[2]`);
    integer(height, 1, scene.height, `${field}.rect[3]`);
    if (left + width > scene.width) fail(`${field}.rect`, 'extends beyond canvas width');
    if (top + height > scene.height) fail(`${field}.rect`, 'extends beyond canvas height');
    if (kind !== 'plate' && kind !== 'mask') {
      slug(layer.clock, `${field}.clock`);
      if (!clocks.has(layer.clock)) fail(`${field}.clock`, 'references an unknown clock');
    }
    if (kind === 'mask') {
      try { decodeCoverage(layer.coverage, width, height, `${field}.coverage`); }
      catch (error) { fail(`${field}.coverage`, error.message); }
      maskBytes += width * height;
    }
    if (kind === 'ripple') {
      integer(layer.seed, 0, 4294967295, `${field}.seed`);
      if (phaseSchema) {
        integer(layer.poses, 1, MAX_POSES, `${field}.poses`);
        rippleBytes += width * height * layer.poses;
        if (rippleBytes > 16_000_000) fail(field, 'ripple tables exceed 16 million samples');
      }
    }
    if (kind === 'pose') {
      if (!Array.isArray(layer.path) || layer.path.length < 1 || layer.path.length > MAX_POSES) fail(`${field}.path`, `must contain 1 to ${MAX_POSES} offset pairs`);
      layer.path.forEach((pair, j) => {
        const pathField = `${field}.path[${j}]`;
        if (!Array.isArray(pair) || pair.length !== 2) fail(pathField, 'must be [dx, dy]');
        integer(pair[0], -edge, edge, `${pathField}[0]`);
        integer(pair[1], -edge, edge, `${pathField}[1]`);
        if (left + pair[0] < 0 || left + pair[0] + width > scene.width || top + pair[1] < 0 || top + pair[1] + height > scene.height) {
          fail(pathField, 'moves rect outside canvas');
        }
      });
      if (Object.hasOwn(layer, 'coverage')) {
        try { decodeCoverage(layer.coverage, width, height, `${field}.coverage`); }
        catch (error) { fail(`${field}.coverage`, error.message); }
        maskBytes += width * height;
      }
    }
    if (kind === 'articulated') {
      exactKeys(layer, ['id', 'kind', 'color', 'rect', 'clock', 'joints', 'parts'], field);
      slug(layer.clock, `${field}.clock`);
      if (!clocks.has(layer.clock)) fail(`${field}.clock`, 'references an unknown clock');
      if (!Array.isArray(layer.joints) || layer.joints.length < 1 || layer.joints.length > 16) {
        fail(`${field}.joints`, 'must contain 1 to 16 joints');
      }
      if (!Array.isArray(layer.parts) || layer.parts.length < 1 || layer.parts.length > 32) {
        fail(`${field}.parts`, 'must contain 1 to 32 parts');
      }
      const jointIds = new Set();
      let poseCount = null, roots = 0;
      layer.joints.forEach((joint, j) => {
        const jointField = `${field}.joints[${j}]`;
        exactKeys(joint, ['id', 'parent', 'pivot', 'path'], jointField);
        slug(joint.id, `${jointField}.id`);
        if (jointIds.has(joint.id)) fail(`${jointField}.id`, 'must be unique');
        if (joint.parent === null) roots++;
        else {
          slug(joint.parent, `${jointField}.parent`);
          if (!jointIds.has(joint.parent)) fail(`${jointField}.parent`, 'must reference an earlier joint');
        }
        jointIds.add(joint.id);
        if (!Array.isArray(joint.pivot) || joint.pivot.length !== 2) fail(`${jointField}.pivot`, 'must be [x, y]');
        integer(joint.pivot[0], 0, width - 1, `${jointField}.pivot[0]`);
        integer(joint.pivot[1], 0, height - 1, `${jointField}.pivot[1]`);
        if (!Array.isArray(joint.path) || joint.path.length < 1 || joint.path.length > MAX_POSES) {
          fail(`${jointField}.path`, `must contain 1 to ${MAX_POSES} [dx, dy, quarterTurn] entries`);
        }
        if (poseCount === null) poseCount = joint.path.length;
        else if (joint.path.length !== poseCount) fail(`${jointField}.path`, 'must have the same pose count as other joints');
        joint.path.forEach((pose, poseIndex) => {
          const poseField = `${jointField}.path[${poseIndex}]`;
          if (!Array.isArray(pose) || pose.length !== 3) fail(poseField, 'must be [dx, dy, quarterTurn]');
          integer(pose[0], -edge, edge, `${poseField}[0]`);
          integer(pose[1], -edge, edge, `${poseField}[1]`);
          integer(pose[2], 0, 3, `${poseField}[2]`);
        });
      });
      if (roots !== 1) fail(`${field}.joints`, 'must contain exactly one root joint');
      const partIds = new Set();
      let maskWork = 0;
      layer.parts.forEach((part, partIndex) => {
        const partField = `${field}.parts[${partIndex}]`;
        exactKeys(part, ['id', 'joint', 'rect', 'coverage'], partField);
        slug(part.id, `${partField}.id`);
        if (partIds.has(part.id)) fail(`${partField}.id`, 'must be unique');
        partIds.add(part.id);
        slug(part.joint, `${partField}.joint`);
        if (!jointIds.has(part.joint)) fail(`${partField}.joint`, 'references an unknown joint');
        if (!Array.isArray(part.rect) || part.rect.length !== 4) fail(`${partField}.rect`, 'must be [left, top, width, height] in layer-local pixels');
        const [partX, partY, partW, partH] = part.rect;
        integer(partX, 0, width - 1, `${partField}.rect[0]`);
        integer(partY, 0, height - 1, `${partField}.rect[1]`);
        integer(partW, 1, width, `${partField}.rect[2]`);
        integer(partH, 1, height, `${partField}.rect[3]`);
        if (partX + partW > width || partY + partH > height) fail(`${partField}.rect`, 'extends beyond layer-local bounds');
        try { decodeCoverage(part.coverage, partW, partH, `${partField}.coverage`); }
        catch (error) { fail(`${partField}.coverage`, error.message); }
        maskBytes += partW * partH;
        maskWork += partW * partH * poseCount;
      });
      if (maskWork > 16_000_000) fail(`${field}.parts`, 'articulated coverage may sample at most 16000000 mask pixels across poses');
      articulationWork += maskWork;
      if (articulationWork > 16_000_000) fail('layers', 'articulated coverage may sample at most 16000000 mask pixels across all poses');
      for (let poseIndex = 0; poseIndex < poseCount; poseIndex++) {
        if (!articulatedFits(scene, layer, poseIndex)) {
          fail(`${field}.joints`, `pose ${poseIndex} moves a covered part pixel outside the canvas`);
        }
      }
    }
    if (maskBytes > 16_000_000) fail('layers', 'binary masks may contain at most 16000000 cropped pixels');
  });

  const events = new Set();
  scene.events.forEach((event, i) => {
    const field = `events[${i}]`;
    exactKeys(event, phaseSchema ? ['id', 'clock', 'start', 'end'] : ['id', 'clock', 'tick'], field);
    slug(event.id, `${field}.id`);
    if (events.has(event.id)) fail(`${field}.id`, 'must be unique');
    events.add(event.id);
    slug(event.clock, `${field}.clock`);
    if (!clocks.has(event.clock)) fail(`${field}.clock`, 'references an unknown clock');
    if (phaseSchema) {
      const readPhase = (value, phaseField) => {
        if (!Array.isArray(value) || value.length !== 2) fail(phaseField, 'must be [numerator, denominator]');
        integer(value[0], 0, Number.MAX_SAFE_INTEGER, `${phaseField}[0]`);
        integer(value[1], 1, Number.MAX_SAFE_INTEGER, `${phaseField}[1]`);
        if (value[0] >= value[1]) fail(phaseField, 'must be a phase in [0, 1)');
        return value;
      };
      const start = readPhase(event.start, `${field}.start`);
      const end = readPhase(event.end, `${field}.end`);
      if (BigInt(start[0]) * BigInt(end[1]) === BigInt(end[0]) * BigInt(start[1])) {
        fail(field, 'start and end must identify different phases');
      }
    } else {
      const clock = scene.clocks.find(item => item.id === event.clock);
      integer(event.tick, 0, clock.period - 1, `${field}.tick`);
    }
  });
  return scene;
}
