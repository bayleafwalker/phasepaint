import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { render, renderOnion } from './render.mjs';

const scene = JSON.parse(await readFile(new URL('./legacy.json', import.meta.url), 'utf8'));

test('render produces browser-compatible RGBA in scene z order and supports solo', () => {
  const frame = render(scene, 0);
  assert.ok(frame instanceof Uint8ClampedArray);
  assert.equal(frame.length, scene.width * scene.height * 4);
  assert.deepEqual(Array.from(frame.slice(0, 4)), [34, 56, 85, 255]);

  const wick = render(scene, 0, 'wick');
  assert.deepEqual(Array.from(wick.slice((11 * scene.width + 23) * 4, (11 * scene.width + 23) * 4 + 4)), [255, 178, 82, 255]);
  assert.deepEqual(Array.from(wick.slice(0, 4)), [0, 0, 0, 0]);
  assert.throws(() => render(scene, 0, 'missing-layer'), /unknown layer id/);
});

test('render seeks deterministically and onion skin blends the previous tick', () => {
  assert.deepEqual(render(scene, 29), render(scene, 29));
  const current = render(scene, 25, 'wick');
  const onion = renderOnion(scene, 25, 'wick');
  assert.ok(onion instanceof Uint8ClampedArray);
  assert.equal(onion.length, current.length);
  assert.notDeepEqual(onion, current);
});

test('render rejects invalid ticks and scenes before allocating coverage masks', () => {
  assert.throws(() => render(scene, -1), /nonnegative safe integer/);
  const large = {
    ...scene,
    width: 2048,
    height: 2048,
    layers: Array.from({ length: 4 }, (_, i) => ({
      id: `plate-${i}`, kind: 'plate', color: '#123456', rect: [0, 0, 2048, 2048],
    })),
  };
  assert.throws(() => render(large, 0), /16 MiB coverage-mask budget/);
  assert.throws(() => render({ ...scene, width: 0 }, 0), /width/);
});

const coverage = values => btoa(String.fromCharCode(...values));

test('render preserves exact static masks and moves an exact masked pose', () => {
  const exact = {
    version: 1, id: 'exact-mask', width: 8, height: 6, hz: 12,
    clocks: [{ id: 'move', period: 4, offset: 0 }],
    layers: [
      { id: 'sky', kind: 'plate', color: '#101820', rect: [0, 0, 8, 6] },
      { id: 'static', kind: 'mask', color: '#f0d040', rect: [0, 0, 3, 3],
        coverage: coverage([255, 0, 0, 0, 255, 0, 0, 0, 255]) },
      { id: 'subject', kind: 'pose', color: '#e04050', rect: [1, 1, 3, 2], clock: 'move',
        path: [[0, 0], [1, 0]], coverage: coverage([255, 0, 0, 0, 255, 0]) },
    ],
    events: [],
  };
  const zero = render(exact, 0);
  const at = (frame, x, y) => Array.from(frame.subarray((y * exact.width + x) * 4, (y * exact.width + x) * 4 + 4));
  assert.deepEqual(at(zero, 0, 0), [240, 208, 64, 255]);
  assert.deepEqual(at(zero, 1, 0), [16, 24, 32, 255]);
  assert.deepEqual(at(zero, 1, 1), [224, 64, 80, 255]);
  assert.deepEqual(at(render(exact, 2), 2, 1), [224, 64, 80, 255]);
  assert.deepEqual(at(render(exact, 2), 1, 2), [16, 24, 32, 255]);
});

test('render rasterizes parented articulated quarter-turn joints deterministically', () => {
  const rig = {
    version: 1, id: 'articulated-mask', width: 8, height: 8, hz: 12,
    clocks: [{ id: 'limb', period: 4, offset: 0 }],
    layers: [
      { id: 'sky', kind: 'plate', color: '#101820', rect: [0, 0, 8, 8] },
      { id: 'figure', kind: 'articulated', color: '#e0a050', rect: [1, 1, 6, 6], clock: 'limb',
        joints: [
          { id: 'root', parent: null, pivot: [2, 2], path: [[0, 0, 0], [1, 0, 0]] },
          { id: 'arm', parent: 'root', pivot: [4, 2], path: [[0, 0, 0], [0, 0, 1]] },
        ],
        parts: [
          { id: 'torso', joint: 'root', rect: [1, 1, 2, 2], coverage: coverage([255, 255, 255, 255]) },
          { id: 'forearm', joint: 'arm', rect: [4, 2, 2, 1], coverage: coverage([255, 255]) },
        ] },
    ],
    events: [],
  };
  const frame0 = render(rig, 0), frame1 = render(rig, 2);
  assert.deepEqual(frame0, render(rig, 0));
  const at = (frame, x, y) => Array.from(frame.subarray((y * rig.width + x) * 4, (y * rig.width + x) * 4 + 4));
  assert.deepEqual(at(frame0, 5, 3), [224, 160, 80, 255]);
  assert.deepEqual(at(frame0, 6, 3), [224, 160, 80, 255]);
  assert.deepEqual(at(frame1, 6, 3), [224, 160, 80, 255]);
  assert.deepEqual(at(frame1, 6, 4), [224, 160, 80, 255]);
  assert.deepEqual(at(frame1, 7, 5), [16, 24, 32, 255]);
});
