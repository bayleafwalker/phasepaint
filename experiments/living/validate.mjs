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
  exactKeys(scene, ['version', 'id', 'width', 'height', 'hz', 'clocks', 'layers', 'events'], 'scene');
  integer(scene.version, 1, 1, 'version');
  slug(scene.id, 'id');
  integer(scene.width, 1, 4096, 'width');
  integer(scene.height, 1, 4096, 'height');
  if (scene.width * scene.height > 4194304) fail('width/height', 'canvas may contain at most 4194304 pixels');
  integer(scene.hz, 1, 240, 'hz');
  for (const [name, value] of [['clocks', scene.clocks], ['layers', scene.layers], ['events', scene.events]]) {
    if (!Array.isArray(value)) fail(name, 'must be an array');
    if (value.length > 64) fail(name, 'may contain at most 64 items');
  }

  const clocks = new Set();
  scene.clocks.forEach((clock, i) => {
    const field = `clocks[${i}]`;
    exactKeys(clock, ['id', 'period', 'offset'], field);
    slug(clock.id, `${field}.id`);
    if (clocks.has(clock.id)) fail(`${field}.id`, 'must be unique');
    clocks.add(clock.id);
    integer(clock.period, 1, 4294967295, `${field}.period`);
    integer(clock.offset, 0, clock.period - 1, `${field}.offset`);
  });

  const layers = new Set();
  scene.layers.forEach((layer, i) => {
    const field = `layers[${i}]`;
    if (!isRecord(layer)) fail(field, 'must be an object');
    const kind = layer.kind;
    const keys = kind === 'plate' ? ['id', 'kind', 'color', 'rect']
      : kind === 'ripple' ? ['id', 'kind', 'color', 'rect', 'clock', 'seed']
        : kind === 'pose' ? ['id', 'kind', 'color', 'rect', 'clock', 'path'] : null;
    if (!keys) fail(`${field}.kind`, 'must be plate, ripple, or pose');
    exactKeys(layer, keys, field);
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
    if (kind !== 'plate') {
      slug(layer.clock, `${field}.clock`);
      if (!clocks.has(layer.clock)) fail(`${field}.clock`, 'references an unknown clock');
    }
    if (kind === 'ripple') integer(layer.seed, 0, 4294967295, `${field}.seed`);
    if (kind === 'pose') {
      if (!Array.isArray(layer.path) || layer.path.length < 1 || layer.path.length > 384) fail(`${field}.path`, 'must contain 1 to 384 offset pairs');
      layer.path.forEach((pair, j) => {
        const pathField = `${field}.path[${j}]`;
        if (!Array.isArray(pair) || pair.length !== 2) fail(pathField, 'must be [dx, dy]');
        integer(pair[0], -4096, 4096, `${pathField}[0]`);
        integer(pair[1], -4096, 4096, `${pathField}[1]`);
        if (left + pair[0] < 0 || left + pair[0] + width > scene.width || top + pair[1] < 0 || top + pair[1] + height > scene.height) {
          fail(pathField, 'moves rect outside canvas');
        }
      });
    }
  });

  const events = new Set();
  scene.events.forEach((event, i) => {
    const field = `events[${i}]`;
    exactKeys(event, ['id', 'clock', 'tick'], field);
    slug(event.id, `${field}.id`);
    if (events.has(event.id)) fail(`${field}.id`, 'must be unique');
    events.add(event.id);
    slug(event.clock, `${field}.clock`);
    if (!clocks.has(event.clock)) fail(`${field}.clock`, 'references an unknown clock');
    const clock = scene.clocks.find(item => item.id === event.clock);
    integer(event.tick, 0, clock.period - 1, `${field}.tick`);
  });
  return scene;
}
