// Recounts every window from frames drawn by the shipped Wasm renderer. Only the definition is shared with flash.mjs.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {openProgram} from '../living/lifeblood/program.mjs'
import {analyse} from './flash.mjs'

const root = new URL('../../', import.meta.url)
const wasm = readFileSync(new URL('experiments/living/lifeblood/life.wasm', root))
const lin = Array.from({length: 256}, (_, c) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const luminance = v => 0.2126 * lin[v & 255] + 0.7152 * lin[v >> 8 & 255] + 0.0722 * lin[v >> 16 & 255]

function chain(ls) {
  const up = [], down = []
  let best = 0
  ls.forEach((y, b) => {
    up[b] = down[b] = 0
    for (let a = 0; a < b; a++) {
      if (Math.abs(ls[a] - y) < 0.1 - 1e-12 || Math.min(ls[a], y) >= 0.8) continue
      if (y > ls[a]) up[b] = Math.max(up[b], down[a] + 1)
      else down[b] = Math.max(down[b], up[a] + 1)
    }
    best = Math.max(best, up[b], down[b])
  })
  return best
}

for (const path of [
  'experiments/living/lifeblood/programs/north-mole.qfp.gz',
  'experiments/living/crossing/glasswater.qfp.gz',
  'experiments/applications/game/gate/moon.qfp.gz',
  'present/stage/letter/letter-357.qfp.gz',
]) test(`${path.split('/').at(-1)}: drawn frames give the same counts`, async () => {
  const bytes = gunzipSync(readFileSync(new URL(path, root)))
  const want = analyse(bytes, {perPixel: true}), {period, hz} = want
  const p = await openProgram(wasm, bytes), n = p.width * p.height
  const changes = Array.from({length: n}, () => [])
  let prior
  for (let t = 0; t <= period + hz; t++) {
    const f = p.draw(t), now = new Uint32Array(f.buffer.slice(f.byteOffset, f.byteOffset + 4 * n))
    for (let i = 0; i < n; i++) if (now[i] !== prior?.[i]) changes[i].push([t, luminance(now[i])])
    prior = now
  }
  const failing = new Int32Array(period), exact = new Int32Array(n)
  changes.forEach((c, i) => {
    if (c.length < 2) return
    let lo = 0, hi = 0, key = '', k = 0
    for (let t = 0; t < period; t++) {
      while (c[lo + 1]?.[0] <= t) lo++
      while (c[hi + 1]?.[0] <= t + hz) hi++
      if (key !== (key = `${lo},${hi}`)) k = chain(c.slice(lo, hi + 1).map(e => e[1]))
      exact[i] = Math.max(exact[i], k)
      if (k > 6) failing[t]++
    }
  })
  assert.deepEqual(exact, want.perPixel.exact)
  assert.equal(Math.max(...failing), want.exact.failing)
})
