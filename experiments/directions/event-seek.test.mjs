import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {LONGFORM_CLOCKS,LONGFORM_EVENT_CLOCKS,nextClockBoundary,previousClockBoundary} from './event-seek.mjs'

const phases = (tick, duration) => Math.floor((tick % duration) * 384 / duration)
const isBoundary = (tick, duration) => tick === 0 || phases(tick, duration) !== phases(tick - 1, duration)

function brute(tick, durations, direction) {
  for (let distance = 1; distance <= 3000; distance++) {
    const candidate = tick + direction * distance
    if (candidate < 0) return null
    if (durations.some(duration => isBoundary(candidate, duration))) return candidate
  }
  return null
}

test('next and previous event seeks match enumerated phase changes', () => {
  const clocks = LONGFORM_EVENT_CLOCKS
  const ticks = [0, ...Array.from({length: 100}, (_, i) => i * 37),
    22651945407000, 22651945407001, 2 ** 48 + 31, Number.MAX_SAFE_INTEGER - 3000]
  for (const tick of ticks) {
    assert.equal(nextClockBoundary(tick, clocks), brute(tick, clocks, 1), `next from ${tick}`)
    assert.equal(previousClockBoundary(tick, clocks), brute(tick, clocks, -1), `previous from ${tick}`)
  }
})

test('clock durations match the shipped pack CLKS block', () => {
  const packed = gunzipSync(readFileSync(new URL('../longform/demo.qfp.gz', import.meta.url)))
  const header = packed.indexOf(Buffer.from('QFP1'))
  const marker = packed.indexOf(Buffer.from('CLKS'))
  assert.notEqual(header, -1)
  assert.notEqual(marker, -1)
  const count = packed.readUInt32LE(header + 16)
  assert.equal(count, LONGFORM_CLOCKS.length)
  assert.deepEqual(Array.from({length: count}, (_, i) => packed.readUInt32LE(marker + 4 + i * 4)),
    LONGFORM_CLOCKS)
})

test('single-phase-per-tick and invalid tick boundaries are handled', () => {
  assert.equal(nextClockBoundary(0, [1]), 1)
  assert.equal(previousClockBoundary(1, [1]), 0)
  assert.equal(previousClockBoundary(0, [97]), null)
  assert.throws(() => nextClockBoundary(-1, [97]), /nonnegative safe integer/)
  assert.throws(() => previousClockBoundary(2 ** 53, [97]), /nonnegative safe integer/)
  assert.throws(() => nextClockBoundary(0, [0]), /positive 32-bit integers/)
  assert.throws(() => nextClockBoundary(0, [2 ** 32]), /positive 32-bit integers/)
  assert.equal(nextClockBoundary(Number.MAX_SAFE_INTEGER, [43200]), null)
})
