import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { render, renderOnion } from './render.mjs';

const scene = JSON.parse(await readFile(new URL('./scene.json', import.meta.url), 'utf8'));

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
