import test from 'node:test';
import assert from 'node:assert/strict';
import { activeAt, exportProfile, phaseIndex, phasesAt } from './phases.mjs';

const exact = { id: 'fast', seconds: [160, 351], offset: [0, 1] };

test('phase modulus stays unreduced across requested sample rates', () => {
  assert.deepEqual(phasesAt([exact], 1, 12).fast, [351n, 1920n]);
  assert.deepEqual(phasesAt([exact], 1, 144).fast, [351n, 23040n]);
  assert.deepEqual(phasesAt([exact], 1920n, 12).fast, [0n, 1920n]);
});

test('phase seek supports negative and large samples deterministically', () => {
  const drivers = [{ id: 'day', seconds: [86400, 1], offset: [0, 1] }];
  const atDay = phasesAt(drivers, 86400n * 12n, 12).day;
  assert.deepEqual(atDay, [0n, 1_036_800n]);
  assert.deepEqual(phasesAt(drivers, 0, 12), phasesAt(drivers, 86400n * 12n, 12));
  assert.deepEqual(phasesAt(drivers, -1, 12).day, [1_036_799n, 1_036_800n]);
  assert.deepEqual(phasesAt(drivers, 10n ** 30n, 12), phasesAt(drivers, 10n ** 30n + 1_036_800n, 12));
});

test('phase index and half-open cyclic intervals preserve exact boundaries', () => {
  assert.equal(phaseIndex([0n, 96n], 96), 0);
  assert.equal(phaseIndex([95n, 96n], 96), 95);
  assert.equal(phaseIndex([96n, 96n], 96), 0);
  assert.equal(activeAt([0n, 96n], [0, 96], [1, 96]), true);
  assert.equal(activeAt([1n, 96n], [0, 96], [1, 96]), false);
  assert.equal(activeAt([95n, 96n], [95, 96], [1, 96]), true);
  assert.equal(activeAt([0n, 96n], [95, 96], [1, 96]), true);
  assert.equal(activeAt([1n, 96n], [95, 96], [1, 96]), false);
  assert.equal(activeAt([7n, 96n], [7, 96], [7, 96]), false);
});

test('profile rounds period and offset with exact signed relative speed error', () => {
  const at12 = exportProfile([exact], 12);
  const at144 = exportProfile([exact], 144);
  assert.deepEqual(at12.clocks, [{ id: 'fast', period: 5, offset: 0 }]);
  assert.deepEqual(at12.errors, [{ id: 'fast', speedError: ['11', '117'] }]);
  assert.equal(at12.loop, '5');
  assert.deepEqual(at144.clocks, [{ id: 'fast', period: 66, offset: 0 }]);
  assert.deepEqual(at144.errors, [{ id: 'fast', speedError: ['-7', '1287'] }]);
  const day = exportProfile([{ id: 'day', seconds: [86400, 1], offset: [1, 96] }], 12);
  assert.deepEqual(day.clocks, [{ id: 'day', period: 1_036_800, offset: 10_800 }]);
  assert.equal(day.loop, '1036800');
});

test('driver, fraction, sample, and export inputs reject ambiguous values', () => {
  assert.throws(() => phasesAt([exact], 0.5, 12), TypeError);
  assert.throws(() => phasesAt([exact], Number.MAX_SAFE_INTEGER + 1, 12), TypeError);
  assert.throws(() => phasesAt([exact], 0, 0), RangeError);
  assert.throws(() => phasesAt([{ ...exact, seconds: [0, 1] }], 0, 12), RangeError);
  assert.throws(() => phasesAt([{ ...exact, offset: [0, 0] }], 0, 12), RangeError);
  assert.throws(() => phasesAt([exact, exact], 0, 12), /duplicate driver id/);
  assert.throws(() => phaseIndex([1n, 0n], 96), RangeError);
  assert.throws(() => phaseIndex([0n, 96n], 0), RangeError);
  assert.throws(() => activeAt([0, 1], [0, 1], [1, 0]), RangeError);
});
