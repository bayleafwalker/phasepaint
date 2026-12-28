import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHistory, edit } from './edit.mjs';
import { validate } from './validate.mjs';

const fixture = JSON.parse(await readFile(new URL('./legacy.json', import.meta.url), 'utf8'));

test('edit immutably replaces fields and validates returned scene', () => {
  const next = edit(fixture, 'wick', {
    color: '#aabbcc', rect: [22, 10, 8, 7], path: [[0, 0], [1, 0]], clock: 'glow',
  });
  assert.equal(next.layers[2].color, '#aabbcc');
  assert.deepEqual(next.layers[2].rect, [22, 10, 8, 7]);
  assert.deepEqual(next.layers[2].path, [[0, 0], [1, 0]]);
  assert.equal(next.layers[2].clock, 'glow');
  assert.equal(fixture.layers[2].color, '#ffb252');
  assert.deepEqual(fixture.layers[2].rect, [23, 11, 8, 7]);
  assert.notEqual(next.layers, fixture.layers);
  assert.notEqual(next.layers[2], fixture.layers[2]);
  assert.equal(validate(next), next);
});

test('edit supports ripple seed and preserves other layers', () => {
  const next = edit(fixture, 'reflection', { seed: 99 });
  assert.equal(next.layers[1].seed, 99);
  assert.equal(next.layers[0], fixture.layers[0]);
});

test('history undo and redo are reversible and new edits clear redo', () => {
  const history = createHistory(fixture);
  const initial = history.scene;
  const changed = history.apply('sky', { color: '#010203' });
  assert.equal(history.undo(), initial);
  assert.equal(history.redo(), changed);
  history.undo();
  history.apply('sky', { rect: [0, 0, 32, 32] });
  assert.equal(history.redo(), null);
  assert.equal(history.undo().layers[0].color, '#223855');
  assert.equal(history.undo(), null);
});

test('invalid edits fail validation without mutating the source scene', () => {
  assert.throws(() => edit(fixture, 'wick', { color: 'red' }), /color: must be #RRGGBB/);
  assert.throws(() => edit(fixture, 'wick', { rect: [60, 30, 8, 7] }), /extends beyond canvas/);
  assert.throws(() => edit(fixture, 'reflection', { path: [[0, 0]] }), /path cannot be edited/);
  assert.throws(() => edit(fixture, 'missing', { color: '#ffffff' }), /unknown layer/);
  assert.equal(fixture.layers[1].seed, 41);
});

test('edit and history immutably update exact masks and articulated joint keys', () => {
  const mask = btoa(String.fromCharCode(255, 0, 0, 255));
  const scene = {
    version: 1, id: 'editable-rig', width: 4, height: 4, hz: 12,
    clocks: [{ id: 'move', period: 2, offset: 0 }], events: [],
    layers: [
      { id: 'sky', kind: 'plate', color: '#000000', rect: [0, 0, 4, 4] },
      { id: 'shape', kind: 'mask', color: '#ffffff', rect: [0, 0, 2, 2], coverage: mask },
      { id: 'rig', kind: 'articulated', color: '#ff0000', rect: [0, 0, 4, 4], clock: 'move',
        joints: [{ id: 'root', parent: null, pivot: [1, 1], path: [[0, 0, 0], [1, 0, 0]] }],
        parts: [{ id: 'part', joint: 'root', rect: [0, 0, 2, 2], coverage: mask }] },
    ],
  };
  const history = createHistory(scene);
  const nextMask = btoa(String.fromCharCode(0, 255, 255, 0));
  history.apply('shape', { coverage: nextMask });
  assert.equal(history.scene.layers[1].coverage, nextMask);
  const joints = [{ id: 'root', parent: null, pivot: [1, 1], path: [[0, 0, 0], [0, 1, 1]] }];
  const parts = [{ id: 'part', joint: 'root', rect: [0, 0, 2, 2], coverage: nextMask }];
  const changed = history.apply('rig', { joints, parts });
  assert.deepEqual(changed.layers[2].joints[0].path[1], [0, 1, 1]);
  assert.notEqual(changed.layers[2].joints, joints);
  joints[0].path[1][1] = 3;
  parts[0].rect[0] = 2;
  assert.deepEqual(changed.layers[2].joints[0].path[1], [0, 1, 1]);
  assert.deepEqual(changed.layers[2].parts[0].rect, [0, 0, 2, 2]);
  assert.equal(history.undo().layers[2].joints[0].path[1][1], 0);
  assert.equal(history.redo().layers[2].joints[0].path[1][1], 1);
});
