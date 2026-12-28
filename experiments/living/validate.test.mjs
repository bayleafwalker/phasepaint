import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validate } from './validate.mjs';

const fixture = JSON.parse(await readFile(new URL('./scene.json', import.meta.url), 'utf8'));
const copy = () => structuredClone(fixture);

test('accepts the scene fixture and returns the original object', () => {
  const scene = copy();
  assert.equal(validate(scene), scene);
});

const rejects = (edit, field) => {
  const scene = copy();
  edit(scene);
  assert.throws(() => validate(scene), error => error instanceof Error && error.message.startsWith(`${field}:`));
};

test('rejects unexpected root keys and unbounded canvas', () => {
  rejects(scene => { scene.extra = true; }, 'scene');
  rejects(scene => { scene.width = 4096; scene.height = 4096; }, 'width/height');
});

test('checks unique IDs within each category and valid clock references', () => {
  rejects(scene => { scene.clocks[1].id = scene.clocks[0].id; }, 'clocks[1].id');
  rejects(scene => { scene.layers[1].id = scene.layers[0].id; }, 'layers[1].id');
  rejects(scene => { scene.layers[1].clock = 'missing'; }, 'layers[1].clock');
  rejects(scene => { scene.events.push({ id: 'high', clock: 'glow', tick: 3 }); }, 'events[1].id');
});

test('checks time fields, layer bounds, path movement, and exact per-kind schema', () => {
  rejects(scene => { scene.clocks[0].offset = scene.clocks[0].period; }, 'clocks[0].offset');
  rejects(scene => { scene.events[0].tick = scene.clocks[1].period; }, 'events[0].tick');
  rejects(scene => { scene.layers[0].rect[0] = -1; }, 'layers[0].rect[0]');
  rejects(scene => { scene.layers[2].path[0][0] = 100; }, 'layers[2].path[0]');
  rejects(scene => { scene.layers[0].clock = 'sway'; }, 'layers[0]');
});
