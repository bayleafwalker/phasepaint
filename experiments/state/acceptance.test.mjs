// Acceptance contract. Owned by the reviewer: propose changes, do not edit.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mix, linearStep, linearAt, blockStep, blockBack, makeLadder, ladderAt, arrivals, growthAt} from './state.mjs'

const MAX = (1n << 64n) - 1n
const noise = (w, h, seed, of = 2) => Uint8Array.from({length: w * h}, (_, i) => mix(seed, i) % of === 0 ? 1 : 0)
const kernel = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]
const grid = {width: 61, height: 37}

test('mixer vectors', () => {
  const ref = (a, b) => { // BigInt restatement of the definition
    const M = 0xffffffffn, mul = (x, y) => x * y & M
    let v = BigInt(a) ^ mul(BigInt(b), 0x9e3779b1n)
    v = mul(v ^ v >> 16n, 0x85ebca6bn); v = mul(v ^ v >> 13n, 0xc2b2ae35n)
    return Number(v ^ v >> 16n)
  }
  for (const a of [0, 1, 7, 0x7fffffff, 0x80000000, 0xffffffff]) for (const b of [0, 1, 12345, 0xffffffff])
    assert.equal(mix(a, b), ref(a, b))
})
test('linear seek equals stepping, in any order, without touching its input', () => {
  const first = noise(61, 37, 5), kept = first.slice(), states = [first]
  for (let t = 1; t <= 300; t++) states.push(linearStep(states[t - 1], grid, kernel))
  for (const t of [300, 0, 1, 255, 256, 2, 129]) assert.deepEqual(linearAt(first, grid, kernel, BigInt(t)), states[t])
  assert.deepEqual(first, kept)
})
test('linear seeks compose at the far end of u64', () => {
  const s = noise(61, 37, 9), skew = [[0, 0], [1, 0], [3, 2]]
  for (const k of [kernel, skew]) for (const a of [1n, 77n, 1n << 40n, MAX - 1n])
    assert.deepEqual(linearAt(linearAt(s, grid, k, a), grid, k, MAX - a), linearAt(s, grid, k, MAX))
})
test('linear rejects an even kernel and a step outside u64', () => {
  const s = noise(61, 37, 9)
  assert.throws(() => linearAt(s, grid, [[0, 0], [1, 0]], 1n))
  for (const t of [-1n, MAX + 1n]) assert.throws(() => linearAt(s, grid, kernel, t))
})
test('block rule runs backwards exactly and matches hand-worked blocks', () => {
  const g = {width: 2, height: 2}
  assert.deepEqual([...blockStep(Uint8Array.of(0, 0, 0, 0), g, 0n)], [1, 1, 1, 1])
  assert.deepEqual([...blockStep(Uint8Array.of(1, 0, 0, 1), g, 0n)], [1, 0, 0, 1])
  assert.deepEqual([...blockStep(Uint8Array.of(1, 0, 0, 0), g, 0n)], [0, 1, 1, 1])
  assert.deepEqual([...blockStep(Uint8Array.of(0, 1, 1, 1), g, 0n)], [0, 0, 0, 1])
  const size = {width: 32, height: 24}, start = noise(32, 24, 3, 4)
  let s = start
  for (let t = 0n; t < 501n; t++) s = blockStep(s, size, t)
  for (let t = 500n; t >= 0n; t--) s = blockBack(s, size, t)
  assert.deepEqual(s, start)
})
test('ladder seeks match play from zero within half a rung of work', () => {
  const size = {width: 32, height: 24}, start = noise(32, 24, 3, 4), states = [start]
  for (let t = 0; t < 400; t++) states.push(blockStep(states[t], size, BigInt(t)))
  const ladder = makeLadder(start, size, {every: 64, length: 401})
  for (const t of [400, 0, 31, 32, 33, 63, 64, 399, 200]) {
    const r = ladderAt(ladder, t)
    assert.deepEqual(r.state, states[t])
    assert.ok(t > 384 ? r.steps <= 64 : r.steps <= 32, `${t}: ${r.steps} steps`)
  }
  assert.throws(() => ladderAt(ladder, 401))
})
test('growth: the arrival map reproduces direct simulation', () => {
  const o = {width: 24, height: 16, seed: 11, epochLength: 90, density: 12}
  for (const e of [0n, 3n, MAX / 90n]) {
    const s = mix(mix(o.seed, Number(e & 0xffffffffn)), Number(e >> 32n)), n = 24 * 16
    let now = Uint8Array.from({length: n}, (_, i) => +(mix(s, i) % 1024 < o.density))
    const arrival = arrivals(o, e)
    const last = e === MAX / 90n ? Number(MAX % 90n) : 89
    for (let m = 0; m <= last; m++) {
      if (m) {
        const old = now
        now = old.map((v, i) => {
          if (v) return 1
          const x = i % 24, y = (i - x) / 24
          const c = old[y * 24 + (x + 1) % 24] + old[y * 24 + (x + 23) % 24] + old[(y + 1) % 16 * 24 + x] + old[(y + 15) % 16 * 24 + x]
          return +(c > 0 && (mix(mix(s, i), m) & 15) < c)
        })
      }
      assert.deepEqual(Uint8Array.from(arrival, a => +(a <= m)), now, `epoch ${e} step ${m}`)
      assert.deepEqual(growthAt(o, e * 90n + BigInt(m)), now)
    }
  }
})
