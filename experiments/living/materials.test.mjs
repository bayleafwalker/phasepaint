import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { rgba, material, indexed } from './materials.mjs';

const scene = JSON.parse(await readFile(new URL('./legacy.json', import.meta.url), 'utf8'));

test('rgba parses exact six digit hex', () => {
  assert.deepEqual(rgba('#64e4cd'), [100, 228, 205, 255]);
  assert.throws(() => rgba('#abc'), TypeError);
});

test('material returns full canvas coverage for its rect', () => {
  const mask = material(scene, scene.layers[1]);
  assert.equal(mask.length, scene.width * scene.height);
  assert.equal(mask.reduce((n, v) => n + (v === 255), 0), 64 * 11);
  assert.equal(mask[20 * 64], 0);
  assert.equal(mask[21 * 64], 255);
});

test('indexed extracts first-seen exact colors and binary masks', () => {
  const result = indexed({ width: 3, height: 1, data: new Uint8Array([1, 2, 3, 255, 9, 8, 7, 255, 1, 2, 3, 255]) });
  assert.deepEqual(result.colors, [[1, 2, 3, 255], [9, 8, 7, 255]]);
  assert.deepEqual([...result.masks[0]], [255, 0, 255]);
  assert.deepEqual([...result.masks[1]], [0, 255, 0]);
  assert.throws(() => indexed({ width: 1, height: 1, data: new Uint8Array([0, 0, 0, 0]) }), TypeError);
});

test('indexed rejects a 257th color', () => {
  const data = new Uint8Array(257 * 4);
  for (let i = 0; i < 257; i++) data.set([i & 255, i >>> 8, 0, 255], i * 4);
  assert.throws(() => indexed({ width: 257, height: 1, data }), RangeError);
});
