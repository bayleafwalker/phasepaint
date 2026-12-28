import test from 'node:test';
import assert from 'node:assert/strict';
import { chance, periodicChance, chanceHash } from './chance.mjs';

test('chance directly seeks deterministically across browser-safe integer ticks', () => {
  const expected = Array.from({ length: 40 }, (_, i) => chance('blue', i, 0.37));
  assert.deepEqual(Array.from({ length: 40 }, (_, i) => chance('blue', i, 0.37)), expected);
  assert.equal(chance('blue', 0, 0.37), chance('blue', 0, 0.37));
  assert.notEqual(chanceHash('blue', 7), chanceHash('gold', 7));
  assert.equal(chance('x', 1_000_000_000_000, 0), false);
  assert.equal(chance('x', 1_000_000_000_000, 1), true);
});

test('probability and tick boundaries are validated', () => {
  assert.equal(chance('x', 0, 0), false);
  assert.equal(chance('x', 0, 1), true);
  for (const tick of [-1, 1n<<64n, 1.5, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => chance('x', tick, 0.5), RangeError);
  for (const p of [-0.01, 1.01, NaN, Infinity]) assert.throws(() => chance('x', 0, p), RangeError);
});

test('periodic chance is stable at exact period boundaries and supports offsets', () => {
  for (const tick of [0, 1, 19, 20, 21, 1000]) {
    assert.equal(periodicChance('s', tick, 20, 0.5), periodicChance('s', tick, 20, 0.5));
  }
  assert.equal(periodicChance('s', 0, 20, 1), periodicChance('s', 19, 20, 1));
  assert.equal(periodicChance('s', 19, 20, 0.5), periodicChance('s', 0, 20, 0.5));
  assert.equal(periodicChance('s', 20, 20, 0.5), chance('s', 1n, 0.5));
  assert.equal(periodicChance('s', 20, 20, 1), true);
  assert.equal(periodicChance('s', Number.MAX_SAFE_INTEGER, 7, 0.4),
    periodicChance('s', BigInt(Number.MAX_SAFE_INTEGER), 7, 0.4));
  assert.equal(periodicChance('s', BigInt(Number.MAX_SAFE_INTEGER) + 1n, 7, 0.4),
    chance('s', (BigInt(Number.MAX_SAFE_INTEGER) + 1n) / 7n, 0.4));
  assert.throws(() => periodicChance('s', 0, 0, 0.5), RangeError);
  assert.throws(() => periodicChance('s', 0, 10, 0.5, 10), RangeError);
});
