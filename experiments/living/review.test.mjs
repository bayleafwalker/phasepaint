import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { review, reviewReport } from './review.mjs';
import { render } from './render.mjs';

const scene = JSON.parse(await readFile(new URL('./legacy.json', import.meta.url), 'utf8'));

test('review accepts generated valid landmarks', () => {
  const landmarks = [
    { t: 0, x: 0, y: 0, rgba: [34, 56, 85, 255] },
    { t: 3, x: 63, y: 31, rgba: [100, 228, 205, 255] },
  ];
  assert.deepEqual(review(scene, landmarks), { ok: true, checked: 2 });
});

test('review reports the first pixel mismatch with its source landmark', () => {
  const landmarks = [
    { t: 0, x: 0, y: 0, rgba: [34, 56, 85, 255] },
    { t: 0, x: 1, y: 0, rgba: [0, 0, 0, 0] },
    { t: 0, x: 2, y: 0, rgba: [34, 56, 85, 255] },
  ];
  assert.throws(
    () => review(scene, landmarks),
    /landmarks\[1\] at \(t=0, x=1, y=0\): expected \[0, 0, 0, 0\], got \[34, 56, 85, 255\]/,
  );
});

test('review rejects malformed and excessive landmark input', () => {
  for (const landmarks of [null, [{}], [{ t: -1, x: 0, y: 0, rgba: [0, 0, 0, 0] }], [{ t: 0, x: 64, y: 0, rgba: [0, 0, 0, 0] }], [{ t: 0, x: 0, y: 0, rgba: [0, 0, 0] }]]) {
    assert.throws(() => review(scene, landmarks));
  }
  assert.throws(() => review(scene, Array.from({ length: 4097 }, () => ({}))), /at most 4096/);
});

test('scene report measures bounds, pose rigidity, direction, phase, light, occlusion, and loop closure', () => {
  const report = reviewReport(scene);
  assert.equal(report.ok, true);
  const wick = report.layers.find(layer => layer.id === 'wick');
  assert.deepEqual(wick.declaredBounds, [23, 11, 31, 18]);
  assert.deepEqual(wick.sampledBounds, [22, 11, 32, 18]);
  assert.deepEqual(wick.coveragePixels, { min: 56, max: 56 });
  assert.equal(wick.rigid, true);
  assert.deepEqual(wick.direction, [-1, 0]);
  assert.deepEqual(wick.wrapDirection, [1, 0]);
  assert.deepEqual(wick.phase, { clock: 'sway', period: 97, offset: 0, samples: 4 });
  assert.deepEqual(wick.luminousPixels, { min: 56, max: 56 });
  assert.deepEqual(wick.occlusionAtTick0, { covered: 56, visible: 56, occluded: 0 });
  assert.equal(wick.loopClosed, true);
  assert.equal(reviewReport(scene, [{
    id: 'wick', sampledBounds: [22, 11, 32, 18], rigid: true, direction: [-1, 0], wrapDirection: [1, 0],
    phase: { clock: 'sway', period: 97, offset: 0, samples: 4 }, loopClosed: true,
  }]).ok, true);
});

test('scene report exposes frozen, reversed, and shifted pose paths', () => {
  const frozen = structuredClone(scene);
  frozen.layers.find(layer => layer.id === 'wick').path = Array.from({ length: 4 }, () => [0, 0]);
  const expectedDirection = [{ id: 'wick', direction: [-1, 0] }];
  assert.throws(() => reviewReport(frozen, expectedDirection),
    /layers\[wick\]\.direction at t=73, x=.* y=.*: expected \[-1,0\], got \[0,0\]/);

  const reversed = structuredClone(scene);
  reversed.layers.find(layer => layer.id === 'wick').path = [[0, 0], [-1, 0], [0, 0], [1, 0]];
  assert.throws(() => reviewReport(reversed, expectedDirection),
    /layers\[wick\]\.direction at t=73, x=.* y=.*: expected \[-1,0\], got \[1,0\]/);

  const discontinuous = structuredClone(scene);
  discontinuous.layers.find(layer => layer.id === 'wick').path = [[0, 0], [1, 0], [0, 0], [-3, 0]];
  assert.throws(() => reviewReport(discontinuous, [{ id: 'wick', wrapDirection: [1, 0] }]),
    /layers\[wick\]\.wrapDirection at t=97, x=.* y=.*: expected \[1,0\], got \[3,0\]/);

  const shifted = structuredClone(scene);
  shifted.layers.find(layer => layer.id === 'wick').path = [[1, 0], [2, 0], [1, 0], [0, 0]];
  assert.throws(() => reviewReport(shifted, [{ id: 'wick', sampledBounds: [22, 11, 32, 18] }]),
    /layers\[wick\]\.sampledBounds/);
  const clipped = structuredClone(scene);
  clipped.layers.find(layer => layer.id === 'wick').path[0] = [-24, 0];
  assert.throws(() => reviewReport(clipped), /layers\[2\]\.path\[0\]: moves rect outside canvas/);
});

test('scene report detects layer order through visible and occluded area', () => {
  const reordered = structuredClone(scene);
  const wick = reordered.layers.pop();
  reordered.layers.unshift(wick);
  const report = reviewReport(reordered);
  const visibleWick = report.layers.find(layer => layer.id === 'wick');
  assert.deepEqual(visibleWick.occlusionAtTick0, { covered: 56, visible: 0, occluded: 56 });
  assert.throws(() => reviewReport(reordered, [{
    id: 'wick', occlusionAtTick0: { covered: 56, visible: 56, occluded: 0 },
  }]), /layers\[wick\]\.occlusionAtTick0 at t=0/);
});

test('scene report samples articulated poses and reports joint and part counts', () => {
  const mask = btoa(String.fromCharCode(255, 255));
  const rig = {
    version: 1, id: 'rig-review', width: 8, height: 8, hz: 12,
    clocks: [{ id: 'limb', period: 4, offset: 0 }], events: [],
    layers: [
      { id: 'sky', kind: 'plate', color: '#101820', rect: [0, 0, 8, 8] },
      { id: 'figure', kind: 'articulated', color: '#e0a050', rect: [1, 1, 6, 6], clock: 'limb',
        joints: [
          { id: 'root', parent: null, pivot: [2, 2], path: [[0, 0, 0], [1, 0, 0]] },
          { id: 'arm', parent: 'root', pivot: [4, 2], path: [[0, 0, 0], [0, 0, 1]] },
        ],
        parts: [
          { id: 'torso', joint: 'root', rect: [1, 1, 2, 2], coverage: btoa(String.fromCharCode(255, 255, 255, 255)) },
          { id: 'arm', joint: 'arm', rect: [4, 2, 2, 1], coverage: mask },
        ] },
    ],
  };
  const report = reviewReport(rig);
  const figure = report.layers.find(layer => layer.id === 'figure');
  assert.equal(figure.rigid, null);
  assert.deepEqual(figure.articulation, { joints: 2, parts: 2, poses: 2 });
  assert.deepEqual(figure.phase, { clock: 'limb', period: 4, offset: 0, samples: 2 });
  assert.equal(figure.loopClosed, true);
  assert.equal(reviewReport(rig, [{ id: 'figure', articulation: { joints: 2, parts: 2, poses: 2 } }]).ok, true);
});

test('render matches an independent scalar source-over compositor', () => {
  for (const tick of [0, 24, 25, 96, 97, 1_000_000_000_000]) {
    const isolated = scene.layers.map(layer => render(scene, tick, layer.id));
    const expected = new Uint8ClampedArray(scene.width * scene.height * 4);
    for (let pixel = 0; pixel < scene.width * scene.height; pixel++) {
      let owner = -1;
      for (let layer = 0; layer < isolated.length; layer++) {
        if (isolated[layer][pixel * 4 + 3] !== 0) owner = layer;
      }
      if (owner >= 0) expected.set(isolated[owner].subarray(pixel * 4, pixel * 4 + 4), pixel * 4);
    }
    assert.deepEqual(render(scene, tick), expected, `scalar compositor differs at tick ${tick}`);
  }
});

test('one-pixel compositor corruption is reported at its first exact landmark', () => {
  const frame = render(scene, 25);
  const offset = (11 * scene.width + 24) * 4;
  const landmark = { t: 25, x: 24, y: 11, rgba: Array.from(frame.subarray(offset, offset + 4)) };
  landmark.rgba[0] ^= 1;
  assert.throws(() => review(scene, [landmark]), /landmarks\[0\] at \(t=25, x=24, y=11\)/);
});
