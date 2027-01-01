// oracle.py was written from the definitions alone and steps through every state without shortcuts.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {mix, linearAt, makeLadder, ladderAt, growthAt} from './state.mjs'

test('seeks match the independent Python simulation', () => {
  const start = (n, seed, of) => Uint8Array.from({length: n}, (_, i) => +(mix(seed, i) % of === 0))
  const size = {width: 96, height: 48}, field = {width: 61, height: 37}
  const kernel = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]], first = start(61 * 37, 5, 2)
  const ladder = makeLadder(start(96 * 48, 3, 4), size, {every: 256, length: 5001})
  const o = {...size, seed: 11, epochLength: 900, density: 4}
  const seek = {
    linear: t => linearAt(first, field, kernel, BigInt(t)),
    blocks: t => ladderAt(ladder, t).state,
    growth: t => growthAt(o, BigInt(t)),
  }
  const lines = execFileSync('python3', [fileURLToPath(new URL('oracle.py', import.meta.url))], {encoding: 'utf8'}).trim().split('\n')
  assert.equal(lines.length, 14)
  for (const line of lines) {
    const [name, t, digest] = line.split(' ')
    assert.equal(createHash('sha256').update(seek[name](+t)).digest('hex'), digest, `${name} ${t}`)
  }
})
