import test from 'node:test';
import assert from 'node:assert/strict';
import { validate } from './validate.mjs';

const phaseScene = () => ({
  version: 2, id: 'phase-score', width: 8, height: 6,
  clocks: [{ id: 'sun' }, { id: 'bell' }],
  layers: [
    { id: 'sky', kind: 'plate', color: '#102030', rect: [0, 0, 8, 6] },
    { id: 'water', kind: 'ripple', color: '#60d0c0', rect: [0, 4, 8, 2], clock: 'sun', seed: 7, poses: 12 },
  ],
  events: [{ id: 'dusk', clock: 'sun', start: [3, 4], end: [1, 4] }],
});

test('accepts v2 phase scenes with id-only clocks, bounded ripple poses, and wrapping intervals', () => {
  const scene = phaseScene();
  assert.equal(validate(scene), scene);
});

test('v2 root and clock schemas do not accept v1 timing fields', () => {
  const withHz = phaseScene(); withHz.hz = 12;
  assert.throws(() => validate(withHz), /scene: must have exactly/);
  const withPeriod = phaseScene(); withPeriod.clocks[0].period = 24;
  assert.throws(() => validate(withPeriod), /clocks\[0\]: must have exactly/);
  const withOffset = phaseScene(); withOffset.clocks[0].offset = 0;
  assert.throws(() => validate(withOffset), /clocks\[0\]: must have exactly/);
});

test('v2 ripples require an integer pose count from 1 through 4096', () => {
  for (const poses of [undefined, 0, 4097, 1.5, Number.MAX_SAFE_INTEGER + 1, '12']) {
    const scene = phaseScene();
    if (poses === undefined) delete scene.layers[1].poses;
    else scene.layers[1].poses = poses;
    assert.throws(() => validate(scene), poses === undefined
      ? /layers\[1\]: must have exactly/ : /layers\[1\]\.poses:/);
  }
  const one = phaseScene(); one.layers[1].poses = 1;
  const maximum = phaseScene(); maximum.layers[1].poses = 4096;
  assert.equal(validate(one), one);
  assert.equal(validate(maximum), maximum);
});

test('v2 event endpoints require safe fractions in [0,1) and distinct rational phases', () => {
  const bad = [
    [1], [-1, 3], [3, 0], [3, 3], [Number.MAX_SAFE_INTEGER + 1, Number.MAX_SAFE_INTEGER + 2],
  ];
  for (const start of bad) {
    const scene = phaseScene(); scene.events[0].start = start;
    assert.throws(() => validate(scene), /events\[0\]\.start/);
  }
  const equal = phaseScene(); equal.events[0].end = [6, 8];
  assert.throws(() => validate(equal), /events\[0\]: start and end must identify different phases/);
});

test('v2 interval equality uses exact BigInt cross products and accepts wrapping', () => {
  const distinctNearOne = phaseScene();
  distinctNearOne.events[0].start = [9007199254740990, 9007199254740991];
  distinctNearOne.events[0].end = [9007199254740989, 9007199254740990];
  assert.equal(validate(distinctNearOne), distinctNearOne);

  const wrapping = phaseScene();
  wrapping.events[0].start = [7, 8];
  wrapping.events[0].end = [1, 8];
  assert.equal(validate(wrapping), wrapping);
});

test('v1 scene shape and integer-tick event validation remain unchanged', () => {
  const old = {
    version: 1, id: 'old-score', width: 8, height: 6, hz: 12,
    clocks: [{ id: 'sun', period: 24, offset: 3 }],
    layers: [
      { id: 'sky', kind: 'plate', color: '#102030', rect: [0, 0, 8, 6] },
      { id: 'water', kind: 'ripple', color: '#60d0c0', rect: [0, 4, 8, 2], clock: 'sun', seed: 7 },
    ],
    events: [{ id: 'dusk', clock: 'sun', tick: 23 }],
  };
  assert.equal(validate(old), old);
  const oldWithPoses = structuredClone(old); oldWithPoses.layers[1].poses = 12;
  assert.throws(() => validate(oldWithPoses), /layers\[1\]: must have exactly/);
  const oldPhaseEvent = structuredClone(old); oldPhaseEvent.events[0] = { id: 'dusk', clock: 'sun', start: [0, 1], end: [1, 2] };
  assert.throws(() => validate(oldPhaseEvent), /events\[0\]: must have exactly/);
});
