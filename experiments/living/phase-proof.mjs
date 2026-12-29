import { activeEvents, poseCount } from './drivers.mjs';
import { prepare, renderValidated } from './render.mjs';
import { phaseIndex, phasesAt } from './phases.mjs';
import { validate } from './validate.mjs';

const HARD_MAX_FRAMES = 4096;
const HARD_MAX_SAMPLES = 1_000_000;
const HARD_MAX_TRANSITIONS = 4096;
const HARD_MAX_PIXEL_WORK = 64_000_000;

function fraction(value, name) {
  if (!Array.isArray(value) || value.length !== 2 || !Number.isSafeInteger(value[0]) ||
      !Number.isSafeInteger(value[1]) || value[1] <= 0 || value[0] < 0 || value[0] >= value[1]) {
    throw new TypeError(`${name} must be a phase fraction in [0,1)`);
  }
  return [BigInt(value[0]), BigInt(value[1])];
}

function sameFraction(a, b) { return a[0] * b[1] === b[0] * a[1]; }

function frameLimit(value, name, hard) {
  if (!Number.isSafeInteger(value) || value < 1 || value > hard) {
    throw new RangeError(`${name} must be an integer from 1 to ${hard}`);
  }
  return value;
}

function boundariesFor(scene, maxFrames) {
  const result = Object.fromEntries(scene.clocks.map(clock => [clock.id, [[0n, 1n]] ]));
  const add = (id, value, label) => {
    const list = result[id];
    if (!list) throw new TypeError(`${label} references unknown clock ${id}`);
    const boundary = fraction(value, label);
    if (!list.some(current => sameFraction(current, boundary))) list.push(boundary);
    if (combinationCount(result) > BigInt(maxFrames)) {
      throw new RangeError(`boundary product exceeds maxFrames ${maxFrames}`);
    }
  };

  for (const layer of scene.layers) {
    if (layer.kind === 'plate' || layer.kind === 'mask') continue;
    const count = poseCount(layer) ?? scene.clocks.find(clock => clock.id === layer.clock)?.period;
    if (!Number.isSafeInteger(count) || count < 1) throw new RangeError(`layer ${layer.id} has no finite pose count`);
    if (count > maxFrames) throw new RangeError(`layer ${layer.id} boundary count ${count} exceeds maxFrames ${maxFrames}`);
    for (let i = 1; i < count; i++) add(layer.clock, [i, count], `layer ${layer.id} pose boundary`);
  }
  for (const event of scene.events) {
    if (scene.version === 2) {
      add(event.clock, event.start, `event ${event.id} start`);
      add(event.clock, event.end, `event ${event.id} end`);
    } else {
      const period = scene.clocks.find(clock => clock.id === event.clock)?.period;
      if (!period) throw new TypeError(`event ${event.id} references unknown clock ${event.clock}`);
      add(event.clock, [event.tick, period], `event ${event.id} tick`);
      add(event.clock, [(event.tick + 1) % period, period], `event ${event.id} end`);
    }
  }
  for (const list of Object.values(result)) {
    list.sort((a, b) => {
      const value = a[0] * b[1] - b[0] * a[1];
      return value < 0n ? -1 : value > 0n ? 1 : 0;
    });
  }
  return result;
}

function cartesian(entries, at = 0, current = {}, output = []) {
  if (at === entries.length) { output.push({ ...current }); return output; }
  const [id, values] = entries[at];
  for (const value of values) {
    current[id] = value;
    cartesian(entries, at + 1, current, output);
  }
  delete current[id];
  return output;
}

function combinationCount(boundaries) {
  return Object.values(boundaries).reduce((total, list) => total * BigInt(list.length), 1n);
}

/** Render every Cartesian combination of the scene's pose and event boundaries once. */
export function enumerateBoundaryFrames(scene, options = {}) {
  const maxFrames = frameLimit(options.maxFrames ?? HARD_MAX_FRAMES, 'maxFrames', HARD_MAX_FRAMES);
  const maxPixelWork = frameLimit(options.maxPixelWork ?? HARD_MAX_PIXEL_WORK, 'maxPixelWork', HARD_MAX_PIXEL_WORK);
  const checked = validate(scene);
  const boundaries = boundariesFor(checked, maxFrames);
  const combinations = combinationCount(boundaries);
  const pixels = BigInt(checked.width) * BigInt(checked.height);
  if (combinations > BigInt(maxFrames)) throw new RangeError(`boundary product ${combinations} exceeds maxFrames ${maxFrames}`);
  if (combinations * pixels > BigInt(maxPixelWork)) throw new RangeError(`boundary render work exceeds maxPixelWork ${maxPixelWork}`);
  prepare(checked);
  const phases = cartesian(Object.entries(boundaries));
  return {
    boundaryCounts: Object.fromEntries(Object.entries(boundaries).map(([id, list]) => [id, list.length])),
    combinations: phases.length,
    frames: phases.map(turns => ({
      phases: turns,
      activeEvents: activeEvents(checked, turns),
      pixels: renderValidated(checked, turns)
    }))
  };
}

export function sampleLoop(scene, drivers, hz) {
  sceneDriverCheck(scene, drivers);
  phasesAt(drivers, 0, hz);
  let loop = 1n;
  const rate = BigInt(hz);
  for (const driver of drivers) {
    const numerator = BigInt(driver.seconds[0]);
    const denominator = BigInt(driver.seconds[1]);
    const periodNumerator = rate * numerator;
    let a = periodNumerator, b = denominator;
    while (b !== 0n) [a, b] = [b, a % b];
    const period = periodNumerator / a;
    loop = loop / gcd(loop, period) * period;
  }
  return loop;
}

function gcd(a, b) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

function sceneDriverCheck(scene, drivers) {
  if (!Array.isArray(drivers) || drivers.length !== scene.clocks.length) {
    throw new RangeError('drivers must drive every scene clock exactly once');
  }
  const ids = new Set(drivers.map(driver => driver?.id));
  if (ids.size !== scene.clocks.length || scene.clocks.some(clock => !ids.has(clock.id))) {
    throw new TypeError('drivers must drive every scene clock exactly once');
  }
}

function stateAt(scene, drivers, sample, hz) {
  const phases = phasesAt(drivers, sample, hz);
  const layers = {};
  for (const layer of scene.layers) {
    if (layer.kind === 'plate' || layer.kind === 'mask') continue;
    const count = poseCount(layer) ?? scene.clocks.find(clock => clock.id === layer.clock).period;
    layers[layer.id] = phaseIndex(phases[layer.clock], count);
  }
  const events = activeEvents(scene, phases);
  return { phases, layers, events, key: JSON.stringify([layers, events]) };
}

function changedState(previous, next) {
  const changedLayers = Object.keys(next.layers).filter(id => previous.layers[id] !== next.layers[id]);
  const before = new Set(previous.events), after = new Set(next.events);
  return {
    changedLayers,
    enteredEvents: next.events.filter(id => !before.has(id)),
    exitedEvents: previous.events.filter(id => !after.has(id))
  };
}

/** Enumerate exact-rational sample transitions for one host rate over a full joint loop. */
export function enumerateTransitions(scene, drivers, hz, options = {}) {
  const maxSamples = frameLimit(options.maxSamples ?? HARD_MAX_SAMPLES, 'maxSamples', HARD_MAX_SAMPLES);
  const maxTransitions = frameLimit(options.maxTransitions ?? 2048, 'maxTransitions', HARD_MAX_TRANSITIONS);
  const maxPixelWork = frameLimit(options.maxPixelWork ?? HARD_MAX_PIXEL_WORK, 'maxPixelWork', HARD_MAX_PIXEL_WORK);
  if (!Number.isSafeInteger(hz) || hz < 1) throw new RangeError('hz must be a positive safe integer');
  const checked = validate(scene);
  const loop = sampleLoop(checked, drivers, hz);
  if (loop > BigInt(maxSamples)) throw new RangeError(`exact sample loop ${loop} exceeds maxSamples ${maxSamples}`);
  const length = Number(loop);
  const initial = stateAt(checked, drivers, 0, hz);
  const points = [{ fromSample: null, toSample: 0, state: initial, changedLayers: Object.keys(initial.layers),
    enteredEvents: [...initial.events], exitedEvents: [] }];
  const pixels = BigInt(checked.width) * BigInt(checked.height);
  if (pixels > BigInt(maxPixelWork)) throw new RangeError(`transition render work exceeds maxPixelWork ${maxPixelWork}`);
  let previous = initial;
  for (let sample = 1; sample < length; sample++) {
    const current = stateAt(checked, drivers, sample, hz);
    if (current.key !== previous.key) {
      if (points.length + 1 > maxTransitions) throw new RangeError(`transition count exceeds maxTransitions ${maxTransitions}`);
      if (BigInt(points.length + 1) * pixels > BigInt(maxPixelWork)) throw new RangeError(`transition render work exceeds maxPixelWork ${maxPixelWork}`);
      points.push({ fromSample: sample - 1, toSample: sample, state: current, ...changedState(previous, current) });
    }
    previous = current;
  }
  if (length > 1 && previous.key !== initial.key) {
    if (points.length + 1 > maxTransitions) throw new RangeError(`transition count exceeds maxTransitions ${maxTransitions}`);
    if (BigInt(points.length + 1) * pixels > BigInt(maxPixelWork)) throw new RangeError(`transition render work exceeds maxPixelWork ${maxPixelWork}`);
    points.push({ fromSample: length - 1, toSample: length, state: initial, wrap: true, ...changedState(previous, initial) });
  }
  prepare(checked);
  return {
    hz,
    loopSamples: length,
    transitions: points.map(({ state, ...point }) => ({
      ...point,
      phases: state.phases,
      activeEvents: state.events,
      pixels: renderValidated(checked, state.phases)
    }))
  };
}

/** Iterate one pose/event cell at a time without retaining frame buffers.
 * Bounds are for phase lookup only. Consumers must budget rendering separately.
 */
export function* boundaryInputs(scene, maxCells = 65536) {
  const count = frameLimit(maxCells, 'maxCells', 65536);
  const boundaries = boundariesFor(validate(scene), count);
  const entries = Object.entries(boundaries);
  const total = Number(combinationCount(boundaries));
  for (let i = 0; i < total; i++) {
    let k = i;
    const phases = {};
    for (let j = entries.length - 1; j >= 0; j--) {
      const [id, values] = entries[j];
      phases[id] = [...values[k % values.length]];
      k = Math.floor(k / values.length);
    }
    yield phases;
  }
}
