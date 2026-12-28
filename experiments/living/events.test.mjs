import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { markers, snapshot } from './events.mjs';

const scene = JSON.parse(await readFile(new URL('./legacy.json', import.meta.url), 'utf8'));

test('snapshot counts occurrences from tick zero through the requested tick', () => {
  assert.deepEqual(snapshot(scene, 0), { high: 0 });
  assert.deepEqual(snapshot(scene, 20), { high: 0 });
  assert.deepEqual(snapshot(scene, 21), { high: 1 });
  assert.deepEqual(snapshot(scene, 21 + 163 * 2), { high: 3 });
  snapshot(scene, 9_000_000);
  assert.deepEqual(snapshot(scene, 346), { high: 2 });
});

test('snapshot handles empty events, offset phases, and large safe ticks', () => {
  assert.deepEqual(snapshot({ clocks: [], events: [] }, 0), {});
  const edge = {
    clocks: [{ id: 'fast', period: 1, offset: 0 }],
    events: [{ id: 'every', clock: 'fast', tick: 0 }],
  };
  assert.throws(() => snapshot(edge, Number.MAX_SAFE_INTEGER), /occurrence count exceeds safe integer range/);
  assert.throws(() => snapshot(edge, Number.MAX_SAFE_INTEGER + 1), RangeError);
});

test('markers returns occurrences in (fromTick, toTick], capped chronologically', () => {
  const custom = {
    clocks: [
      { id: 'a', period: 3, offset: 1 },
      { id: 'b', period: 4, offset: 0 },
    ],
    events: [
      { id: 'first', clock: 'a', tick: 0 },
      { id: 'second', clock: 'b', tick: 2 },
    ],
  };
  assert.deepEqual(markers(custom, 0, 10), [
    { id: 'first', tick: 2 }, { id: 'second', tick: 2 },
    { id: 'first', tick: 5 }, { id: 'second', tick: 6 },
    { id: 'first', tick: 8 }, { id: 'second', tick: 10 },
  ]);
  assert.deepEqual(markers(custom, 2, 10, 2), [
    { id: 'first', tick: 5 }, { id: 'second', tick: 6 },
  ]);
  assert.deepEqual(markers(custom, 10, 10), []);
  assert.throws(() => markers(custom, 10, 2), RangeError);
});

test('markers stops safely at the maximum safe absolute tick', () => {
  const edge = {
    clocks: [{ id: 'fast', period: 1, offset: 0 }],
    events: [{ id: 'every', clock: 'fast', tick: 0 }],
  };
  assert.deepEqual(markers(edge, Number.MAX_SAFE_INTEGER - 2, Number.MAX_SAFE_INTEGER, 5), [
    { id: 'every', tick: Number.MAX_SAFE_INTEGER - 1 },
    { id: 'every', tick: Number.MAX_SAFE_INTEGER },
  ]);
  assert.throws(() => markers(edge, 0, 1, 4097), RangeError);
});
