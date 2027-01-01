import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mix, arrivals, season, seasonAt, growthAt, blockStep, blockView} from './state.mjs'

const o = {width: 96, height: 48, seed: 11, epochLength: 1200, density: 4}
const live = s => s.reduce((a, b) => a + b)

test('sampled seasons close without a jump and differ from each other', () => {
  const seen = new Set()
  for (const e of [0n, 1n, 2n, 365n, 1n << 40n, ((1n << 64n) - 1n) / 1200n]) {
    const s = season(o, e), full = o.width * o.height
    assert.equal(live(seasonAt(s, 599)), full, `epoch ${e} fills`)
    assert.equal(live(seasonAt(s, 1199)), 0, `epoch ${e} empties`)
    assert.ok(live(seasonAt(s, 0)) < full / 50)
    for (let n = 1; n < 1200; n++) assert.ok(Math.abs(live(seasonAt(s, n)) - live(seasonAt(s, n - 1))) < full / 20)
    seen.add(seasonAt(s, 40).join(''))
  }
  assert.equal(seen.size, 6)
})
test('an epoch too short to finish reports open cells', () => {
  assert.ok(season({...o, epochLength: 40}, 0n).freeze.includes(65535))
  assert.throws(() => season({...o, epochLength: 41}, 0n))
})
test('growth playback returns to an earlier epoch exactly', () => {
  const a = growthAt(o, 50n)
  growthAt(o, 5000n)
  assert.deepEqual(growthAt(o, 50n), a)
  assert.deepEqual(a, Uint8Array.from(arrivals(o, 0n), v => +(v <= 50)))
})
test('the block display keeps its live count, where raw states invert', () => {
  const g = {width: 32, height: 24}, start = Uint8Array.from({length: 768}, (_, i) => +(mix(3, i) % 8 === 0))
  const next = blockStep(start, g, 0n)
  assert.equal(live(next), 768 - live(start))
  assert.equal(live(blockView(next, 1n)), live(start))
})
