import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { beacon } from './beacon.mjs';
import { driversFor } from './drivers.mjs';
import { enumerateBoundaryFrames, enumerateTransitions } from './phase-proof.mjs';
import { render } from './render.mjs';

function tiny() {
  return {
    version: 2, id: 'phase-proof', width: 4, height: 3,
    clocks: [{ id: 'sun' }, { id: 'bell' }],
    layers: [
      { id: 'sky', kind: 'plate', color: '#102030', rect: [0, 0, 4, 3] },
      { id: 'wick', kind: 'pose', color: '#e0b050', rect: [0, 0, 1, 1], clock: 'sun', path: [[0, 0], [1, 0]] },
      { id: 'water', kind: 'ripple', color: '#40c0b0', rect: [0, 2, 4, 1], clock: 'bell', seed: 3, poses: 3 },
    ],
    events: [{ id: 'rise', clock: 'bell', start: [1, 3], end: [2, 3] }],
  };
}

const drivers = [
  { id: 'sun', seconds: [1, 1], offset: [0, 1] },
  { id: 'bell', seconds: [1, 1], offset: [0, 1] },
];

test('driver-free proof enumerates union boundaries as a bounded Cartesian product', () => {
  const result = enumerateBoundaryFrames(tiny());
  assert.deepEqual(result.boundaryCounts, { sun: 2, bell: 3 });
  assert.equal(result.combinations, 6);
  assert.equal(result.frames.length, 6);
  const indexed = result.frames.map(frame => Object.values(frame.phases).map(value => value.join('/')));
  assert.ok(indexed.some(phases => phases.join(',') === '1/2,1/3'));
  for (const frame of result.frames) {
    assert.deepEqual(frame.pixels, render(tiny(), frame.phases));
  }
});

test('rate-specific exact transitions report layer and event changes and the wrap', () => {
  const scene = tiny();
  const result = enumerateTransitions(scene, drivers, 12);
  assert.equal(result.loopSamples, 12);
  assert.deepEqual(result.transitions.map(item => item.toSample), [0, 4, 6, 8, 12]);
  assert.deepEqual(result.transitions[1].changedLayers, ['water']);
  assert.deepEqual(result.transitions[1].enteredEvents, ['rise']);
  assert.deepEqual(result.transitions[3].exitedEvents, ['rise']);
  assert.equal(result.transitions.at(-1).wrap, true);
  for (const transition of result.transitions) {
    assert.deepEqual(transition.pixels, render(scene, transition.phases));
  }
});

test('different host rates enumerate their own exact transition grids', () => {
  const scene = tiny();
  const at6 = enumerateTransitions(scene, drivers, 6);
  assert.equal(at6.loopSamples, 6);
  assert.deepEqual(at6.transitions.map(item => item.toSample), [0, 2, 3, 4, 6]);
  const at144 = enumerateTransitions(scene, [{ id: 'sun', seconds: [160, 351], offset: [0, 1] }, drivers[1]], 144);
  assert.equal(at144.loopSamples, 23040);
});

test('enumerators reject excessive boundary products, sample loops, and render work', () => {
  assert.throws(() => enumerateBoundaryFrames(tiny(), { maxFrames: 5 }), /boundary product.*maxFrames 5/);
  assert.throws(() => enumerateBoundaryFrames(tiny(), { maxPixelWork: 71 }), /maxPixelWork/);
  assert.throws(() => enumerateTransitions(tiny(), drivers, 12, { maxSamples: 11 }), /exact sample loop 12/);
  assert.throws(() => enumerateTransitions(tiny(), drivers, 12, { maxTransitions: 4 }), /transition count exceeds maxTransitions 4/);
  assert.throws(() => enumerateTransitions(tiny(), drivers, 12, { maxPixelWork: 59 }), /maxPixelWork/);
  assert.throws(() => enumerateTransitions(tiny(), [{ id: 'sun', seconds: [1.5, 1], offset: [0, 1] }, drivers[1]], 12), /BigInt or safe integer/);
  const hugeV1 = {
    version: 1, id: 'large-cycle', width: 2, height: 2, hz: 12,
    clocks: [{ id: 'slow', period: 0xffff_ffff, offset: 0 }],
    layers: [
      { id: 'sky', kind: 'plate', color: '#102030', rect: [0, 0, 2, 2] },
      { id: 'ripple', kind: 'ripple', color: '#40c0b0', rect: [0, 1, 2, 1], clock: 'slow', seed: 1 },
    ],
    events: [],
  };
  assert.throws(() => enumerateBoundaryFrames(hugeV1, { maxFrames: 1024 }), /boundary count 4294967295/);
});

test('real Reed Light and North Mole fixtures fit the boundary proof budget', () => {
  const reed = JSON.parse(fs.readFileSync(new URL('./scene.json', import.meta.url), 'utf8'));
  const reedProof = enumerateBoundaryFrames(reed, { maxFrames: 1024 });
  assert.deepEqual(reedProof.boundaryCounts, { sway: 4, glow: 163 });
  assert.equal(reedProof.combinations, 652);

  const mole = beacon();
  const moleProof = enumerateBoundaryFrames(mole, { maxFrames: 1024 });
  assert.deepEqual(moleProof.boundaryCounts, { turn: 15, swell: 16 });
  assert.equal(moleProof.combinations, 240);
  const transitions = enumerateTransitions(mole, driversFor(mole), 12);
  assert.equal(transitions.loopSamples, 240);
  assert.equal(transitions.transitions.length, 241);
  assert.deepEqual(transitions.transitions.find(item => item.toSample === 24).enteredEvents, ['passing-light']);
  assert.deepEqual(transitions.transitions.find(item => item.toSample === 25).exitedEvents, ['passing-light']);
  assert.equal(transitions.transitions.at(-1).wrap, true);
});

test('transition budgets stop during enumeration before excess render work accumulates', () => {
  const mole = beacon();
  assert.throws(() => enumerateTransitions(mole, driversFor(mole), 12, { maxTransitions: 16 }),
    /transition count exceeds maxTransitions 16/);
  assert.throws(() => enumerateTransitions(mole, driversFor(mole), 12, { maxPixelWork: 4608 * 2 }),
    /transition render work exceeds maxPixelWork/);
});
