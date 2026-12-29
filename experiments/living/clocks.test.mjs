import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { clockTicks, localTick, phase } from './clocks.mjs';

const scene = JSON.parse(await readFile(new URL('./legacy.json', import.meta.url), 'utf8'));

test('local ticks apply offset and wrap at period', () => {
  assert.equal(localTick(scene.clocks[0], 0), 0);
  assert.equal(localTick(scene.clocks[1], 0), 11);
  assert.equal(localTick(scene.clocks[1], 152), 0);
  assert.equal(localTick(scene.clocks[1], 163), 11);
});

test('phase evenly selects path entries and wraps by the clock period', () => {
  const poses = scene.layers.find((layer) => layer.id === 'wick').path;
  const clock = scene.clocks[0];
  assert.deepEqual([0, 24, 25, 48, 49, 72, 73, 96, 97].map((t) => phase(clock, t, poses)),
    [poses[0], poses[0], poses[1], poses[1], poses[2], poses[2], poses[3], poses[3], poses[0]]);
});

test('set-of-clocks seek is deterministic and independent of seek history', () => {
  const expected = { sway: 88, glow: 33 };
  assert.deepEqual(clockTicks(scene.clocks, 185), expected);
  clockTicks(scene.clocks, 9_000_000);
  assert.deepEqual(clockTicks(scene.clocks, 185), expected);
});

test('large valid ticks avoid addition overflow and unsafe ticks are rejected', () => {
  const clock = { id: 'edge', period: 0xffff_ffff, offset: 0xffff_fffe };
  assert.equal(localTick(clock, Number.MAX_SAFE_INTEGER),
    ((Number.MAX_SAFE_INTEGER % clock.period) + clock.offset) % clock.period);
  assert.throws(() => localTick(clock, Number.MAX_SAFE_INTEGER + 1), RangeError);
  assert.throws(() => localTick({ period: 0xffff_ffff, offset: 0xffff_ffff }, 0), RangeError);
});

test('invalid pose sets and duplicate clocks fail explicitly', () => {
  assert.throws(() => phase(scene.clocks[0], 0, []), RangeError);
  assert.throws(() => clockTicks([scene.clocks[0], scene.clocks[0]], 0), /duplicate clock id/);
});

test('long layered paths reach the last slot and still reject one too many', () => {
  const clock = { period: 4096, offset: 0 };
  const path = Array.from({ length: 4096 }, (_, i) => i);
  assert.equal(phase(clock, 4095, path), 4095);
  assert.equal(phase(clock, 4096, path), 0);
  assert.throws(() => phase(clock, 4096, [...path, 4096]), /4096/);
});
