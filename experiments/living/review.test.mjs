import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { review } from './review.mjs';

const scene = JSON.parse(await readFile(new URL('./scene.json', import.meta.url), 'utf8'));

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
