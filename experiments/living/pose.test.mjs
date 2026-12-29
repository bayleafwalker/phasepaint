import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { translate, compileLift } from './pose.mjs';

const scene = JSON.parse(await readFile(new URL('./legacy.json', import.meta.url), 'utf8'));
const layer = scene.layers.find(item => item.kind === 'pose');

test('translate moves a full-canvas mask according to the selected path entry', () => {
  const mask = new Uint8Array(scene.width * scene.height);
  mask[11 * scene.width + 23] = 255;
  const moved = translate(scene, layer, mask, 1);
  assert.notEqual(moved, mask);
  assert.equal(moved[11 * scene.width + 24], 255);
  assert.equal(moved[11 * scene.width + 23], 0);
  assert.equal(mask[11 * scene.width + 23], 255);
});

test('translate rejects an out-of-range path index and a clipped pose', () => {
  const mask = new Uint8Array(scene.width * scene.height);
  assert.throws(() => translate(scene, layer, mask, layer.path.length), RangeError);
  const clipped = { ...layer, path: [[-24, 0]] };
  assert.throws(() => translate(scene, clipped, mask, 0), /clips the canvas/);
});

test('compileLift creates a 384-entry source-sampling offset table', () => {
  const table = compileLift(scene, layer);
  assert.equal(table.length, 384);
  assert.deepEqual(Array.from(table.slice(0, 4)), [0, -1, 0, 1]);
  assert.equal(table[4], 0);
});

test('compileLift rejects non-pose layers', () => {
  assert.throws(() => compileLift(scene, scene.layers[0]), TypeError);
});

test('the indexed LIFT table keeps its independent 384-entry bound', () => {
  const long = { ...layer, path: Array.from({ length: 385 }, () => [0, 0]) };
  assert.throws(() => compileLift(scene, long), /384/);
});
