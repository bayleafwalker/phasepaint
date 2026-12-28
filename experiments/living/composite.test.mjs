import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { composite } from './composite.mjs';

const scene = JSON.parse(await readFile(new URL('./legacy.json', import.meta.url), 'utf8'));

test('composite returns transparent straight RGBA and exact coverage alpha', () => {
  const mask = new Uint8Array(scene.width * scene.height);
  mask[0] = 128;
  mask[1] = 255;
  const result = composite(scene, [{ mask, color: [20, 40, 60, 128] }]);
  assert.ok(result instanceof Uint8ClampedArray);
  assert.deepEqual(Array.from(result.slice(0, 8)), [20, 40, 60, 64, 20, 40, 60, 128]);
  assert.deepEqual(Array.from(result.slice(8, 12)), [0, 0, 0, 0]);
});

test('layers composite in back-to-front order with opaque occlusion', () => {
  const mask = new Uint8Array(scene.width * scene.height).fill(255);
  const result = composite(scene, [
    { mask, color: [10, 20, 30, 255] },
    { mask, color: [200, 150, 100, 255] },
  ]);
  assert.deepEqual(Array.from(result.slice(0, 4)), [200, 150, 100, 255]);
});

test('composite rejects malformed dimensions, masks, and colors', () => {
  const mask = new Uint8Array(scene.width * scene.height);
  assert.throws(() => composite({ width: 0, height: 1 }, []), TypeError);
  assert.throws(() => composite({ width: 4096, height: 4096 }, []), TypeError);
  assert.throws(() => composite(scene, [{ mask: new Uint8Array(1), color: [0, 0, 0, 255] }]), /full-canvas/);
  assert.throws(() => composite(scene, [{ mask, color: [0, 0, 0] }]), /color/);
  assert.throws(() => composite(scene, [{ mask, color: [0, 0, 256, 255] }]), /color/);
});
