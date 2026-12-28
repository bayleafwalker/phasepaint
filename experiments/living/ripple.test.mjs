import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bakeRippleCycle, ripple } from './ripple.mjs';

const scene = JSON.parse(await readFile(new URL('./legacy.json', import.meta.url), 'utf8'));
const layer = scene.layers.find((item) => item.kind === 'ripple');

function differs(a, b) {
  return a.some((value, index) => value !== b[index]);
}

test('ripple is deterministic and covers only its rectangle', () => {
  const first = ripple(scene, layer, 23, 163);
  assert.deepEqual(first, ripple(scene, layer, 23, 163));
  assert.equal(first.length, scene.width * scene.height);
  let inside = 0;
  const [left, top, width, height] = layer.rect;
  for (let y = 0; y < scene.height; y++) {
    for (let x = 0; x < scene.width; x++) {
      const covered = first[y * scene.width + x];
      const inRect = x >= left && y >= top && x < left + width && y < top + height;
      assert.ok(covered === 0 || covered === 255);
      if (inRect) inside += covered === 255;
      else assert.equal(covered, 0);
    }
  }
  assert.ok(inside > 0);
  assert.ok(inside < width * height);
});

test('ripple changes with phase and seed', () => {
  const frameA = ripple(scene, layer, 5, 16);
  const frameB = ripple(scene, layer, 9, 16);
  const otherSeed = ripple(scene, { ...layer, seed: layer.seed + 1 }, 5, 16);
  assert.ok(differs(frameA, frameB), 'different phases should produce different coverage');
  assert.ok(differs(frameA, otherSeed), 'different seeds should produce different coverage');
});

test('baked ordinary playback cycle has 16 deterministic full-canvas frames', () => {
  const cycle = bakeRippleCycle(scene, layer);
  assert.equal(cycle.length, 16);
  assert.ok(cycle.every((frame) => frame instanceof Uint8Array && frame.length === scene.width * scene.height));
  assert.deepEqual(cycle[0], ripple(scene, layer, 0, 16));
  assert.deepEqual(cycle, bakeRippleCycle(scene, layer));
});

test('ripple rejects invalid clock arguments and out-of-bounds rectangles', () => {
  assert.throws(() => ripple(scene, layer, 16, 16), RangeError);
  assert.throws(() => ripple(scene, layer, 0, 0), RangeError);
  assert.throws(() => ripple(scene, { ...layer, rect: [63, 21, 2, 1] }, 0, 16), RangeError);
});
