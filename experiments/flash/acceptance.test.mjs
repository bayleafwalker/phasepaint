// Acceptance contract. Owned by the reviewer: propose changes, do not edit.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {transitions, analyse} from './flash.mjs'

const root = new URL('../../', import.meta.url)
const load = p => gunzipSync(readFileSync(new URL(p, root)))
// One-row LFB1 builder. layers: [ink, clock, poses], a pose is a list of [a,b).
function program({w = 4, h = 1, hz = 8, clocks = [], layers, ground = 0xff000000}) {
  const out = [0x3142464c, w, h, hz, clocks.length, layers.length, 0, ground, ...clocks.flat()]
  for (const [ink, clock, poses] of layers) {
    const at = out.length, body = poses.map(p => p.flat())
    let cursor = at + 3 + poses.length + 1
    out.push(ink, clock, poses.length, cursor)
    for (const b of body) out.push(cursor += b.length)
    out.push(...body.flat())
  }
  return Buffer.from(new Uint32Array(out).buffer)
}
function brute(ls) { // longest alternating chain by O(n^2) dynamic programming
  const up = ls.map(() => 0), down = ls.map(() => 0)
  let best = 0
  for (let b = 0; b < ls.length; b++) for (let a = 0; a < b; a++) {
    if (Math.abs(ls[a] - ls[b]) < 0.1 - 1e-12 || Math.min(ls[a], ls[b]) >= 0.8) continue
    if (ls[b] > ls[a]) up[b] = Math.max(up[b], down[a] + 1)
    else down[b] = Math.max(down[b], up[a] + 1)
    best = Math.max(best, up[b], down[b])
  }
  return best
}
const white = 0xffffffff, grey = 0xff808080

test('transition count matches the quadratic definition', () => {
  let s = 7
  const next = () => (s = Math.imul(s, 1103515245) + 12345 >>> 0) / 2 ** 32
  for (let i = 0; i < 4000; i++) {
    const ls = Array.from({length: 1 + Math.floor(next() * 14)}, () =>
      i % 2 ? next() : [0, 0.05, 0.1, 0.75, 0.79, 0.8, 0.85, 0.9, 1][Math.floor(next() * 9)])
    assert.equal(transitions(ls), brute(ls), JSON.stringify(ls))
  }
})
test('a slow ramp counts once and bright-only swings do not count', () => {
  assert.equal(transitions([0, .05, .1, .15, .2, .25]), 1)
  assert.equal(transitions([.85, .98, .85, .98]), 0)
})
test('a strobe is found with its full area', () => {
  const r = analyse(program({clocks: [[2, 1, 0]], layers: [[white, 0, [[[0, 3]], []]]]}))
  assert.equal(r.period, 2)
  assert.equal(r.exact.transitions, 8)
  assert.equal(r.exact.failing, 3)
  assert.equal(r.bound.max, 8)
  assert.equal(r.bound.failing, 3)
})
test('a fixed layer hides a strobe below it, and not one above it', () => {
  const strobe = [white, 0, [[[0, 4]], []]], lid = [grey, 64, [[[0, 2]]]]
  const under = analyse(program({clocks: [[2, 1, 0]], layers: [strobe, lid]}))
  assert.deepEqual([under.exact.failing, under.bound.failing], [2, 2])
  const over = analyse(program({clocks: [[2, 1, 0]], layers: [lid, strobe]}))
  assert.deepEqual([over.exact.failing, over.bound.failing], [4, 4])
})
test('two individually slow clocks can fail only together', () => {
  // Opposed layers on coprime periods; the joint period is longer than either clock.
  const r = analyse(program({clocks: [[4, 1, 0], [5, 1, 0]],
    layers: [[white, 0, [[[0, 1]], []]], [0xff000000, 1, [[[0, 1]], []]]]}))
  assert.equal(r.period, 20)
  assert.ok(r.exact.transitions <= r.bound.max)
})
test('reverse clocks and static clocks', () => {
  const r = analyse(program({clocks: [[8, 7, 3], [9, 0, 2]], layers: [[white, 0, [[[1, 2]], []]], [grey, 1, [[[3, 4]], []]]]}))
  assert.equal(r.period, 8)
  assert.equal(r.exact.transitions, 2)
})
test('a layer with more than 32 poses is active only in its own pose', () => {
  const poses = Array.from({length: 40}, (_, i) => i === 1 ? [[0, 1]] : [])
  const r = analyse(program({hz: 40, clocks: [[40, 1, 0]], layers: [[white, 0, poses]]}))
  assert.deepEqual([r.exact.transitions, r.bound.max], [2, 2])
})
for (const [name, path, period] of [
  ['North Mole', 'experiments/living/lifeblood/programs/north-mole.qfp.gz', 2880],
  ['Glasswater', 'experiments/living/crossing/glasswater.qfp.gz', 5184],
  ['Last Ferry', 'experiments/living/ferry/last-ferry.qfp.gz', 17280],
]) test(`${name}: the structural bound never falls below the exact count`, () => {
  const r = analyse(load(path), {perPixel: true})
  assert.equal(r.period, period)
  const {exact, bound} = r.perPixel
  assert.equal(exact.length, r.width * r.height)
  for (let p = 0; p < exact.length; p++) assert.ok(exact[p] <= bound[p], `pixel ${p}: ${exact[p]} > ${bound[p]}`)
  assert.equal(Math.max(...exact), r.exact.transitions)
  assert.ok(r.exact.failing <= r.bound.failing)
})
