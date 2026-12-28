import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHistory, edit } from './edit.mjs';
import { validate } from './validate.mjs';

const fixture = JSON.parse(await readFile(new URL('./scene.json', import.meta.url), 'utf8'));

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
