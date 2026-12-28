import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validate } from './validate.mjs';

const fixture = JSON.parse(await readFile(new URL('./legacy.json', import.meta.url), 'utf8'));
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

const coverage = values => btoa(String.fromCharCode(...values));

test('accepts exact static and moving binary masks while preserving legacy pose scenes', () => {
  const scene = {
    version: 1, id: 'masks', width: 4, height: 4, hz: 12,
    clocks: [{ id: 'walk', period: 4, offset: 0 }],
    layers: [
      { id: 'sky', kind: 'plate', color: '#000000', rect: [0, 0, 4, 4] },
      { id: 'cutout', kind: 'mask', color: '#ffffff', rect: [0, 0, 2, 2], coverage: coverage([255, 0, 0, 255]) },
      { id: 'walker', kind: 'pose', color: '#ff0000', rect: [1, 1, 2, 2], clock: 'walk', path: [[0, 0], [1, 0]],
        coverage: coverage([255, 0, 0, 255]) },
    ],
    events: [],
  };
  assert.equal(validate(scene), scene);
  const old = structuredClone(fixture);
  assert.equal(validate(old), old);
});

test('rejects malformed, non-binary, and empty exact masks', () => {
  const scene = () => ({
    version: 1, id: 'bad-mask', width: 2, height: 2, hz: 12, clocks: [], events: [],
    layers: [
      { id: 'sky', kind: 'plate', color: '#000000', rect: [0, 0, 2, 2] },
      { id: 'cutout', kind: 'mask', color: '#ffffff', rect: [0, 0, 2, 2], coverage: coverage([255, 0, 255, 0]) },
    ],
  });
  const malformed = scene(); malformed.layers[1].coverage = coverage([255, 17, 255, 0]);
  assert.throws(() => validate(malformed), /layers\[1\]\.coverage.*0 or 255/);
  const empty = scene(); empty.layers[1].coverage = coverage([0, 0, 0, 0]);
  assert.throws(() => validate(empty), /layers\[1\]\.coverage.*cover at least one/);
  const truncated = scene(); truncated.layers[1].coverage = coverage([255, 0, 255]);
  assert.throws(() => validate(truncated), /layers\[1\]\.coverage.*wrong encoded length/);
});

test('validates articulated parent chains, shared pose counts, and canvas-safe turns', () => {
  const rig = {
    version: 1, id: 'rig', width: 6, height: 6, hz: 12,
    clocks: [{ id: 'move', period: 4, offset: 0 }], events: [],
    layers: [
      { id: 'sky', kind: 'plate', color: '#000000', rect: [0, 0, 6, 6] },
      { id: 'body', kind: 'articulated', color: '#ffffff', rect: [0, 0, 6, 6], clock: 'move',
        joints: [
          { id: 'root', parent: null, pivot: [1, 1], path: [[0, 0, 0], [0, 0, 0]] },
          { id: 'arm', parent: 'root', pivot: [3, 1], path: [[0, 0, 0], [0, 0, 1]] },
        ],
        parts: [
          { id: 'body', joint: 'root', rect: [0, 0, 2, 2], coverage: coverage([255, 255, 255, 255]) },
          { id: 'arm', joint: 'arm', rect: [3, 1, 2, 1], coverage: coverage([255, 255]) },
        ] },
    ],
  };
  assert.equal(validate(rig), rig);
  const orphan = structuredClone(rig); orphan.layers[1].joints[1].parent = 'missing';
  assert.throws(() => validate(orphan), /layers\[1\]\.joints\[1\]\.parent.*earlier joint/);
  const mismatched = structuredClone(rig); mismatched.layers[1].joints[1].path.pop();
  assert.throws(() => validate(mismatched), /layers\[1\]\.joints\[1\]\.path.*same pose count/);
  const clipped = structuredClone(rig); clipped.layers[1].joints[0].path[1] = [5, 0, 0];
  assert.throws(() => validate(clipped), /moves a covered part pixel outside the canvas/);
});

test('caps total articulated mask-pixel work across all layers before runaway validation', () => {
  const mask = btoa(String.fromCharCode(...new Array(4096).fill(255)));
  const path = Array.from({ length: 384 }, () => [0, 0, 0]);
  const scene = {
    version: 1, id: 'bounded-rigs', width: 64, height: 64, hz: 12,
    clocks: [{ id: 'still', period: 384, offset: 0 }], events: [],
    layers: [
      { id: 'sky', kind: 'plate', color: '#000000', rect: [0, 0, 64, 64] },
      ...Array.from({ length: 11 }, (_, i) => ({
        id: `rig-${i}`, kind: 'articulated', color: '#ffffff', rect: [0, 0, 64, 64], clock: 'still',
        joints: [{ id: 'root', parent: null, pivot: [0, 0], path }],
        parts: [{ id: 'body', joint: 'root', rect: [0, 0, 64, 64], coverage: mask }],
      })),
    ],
  };
  assert.throws(() => validate(scene), /16000000 mask pixels across all poses/);
});
