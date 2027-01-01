import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {openGrowth, expandSeason, seasonOf} from './grow.mjs'

const file = new Uint8Array(readFileSync(new URL('cove.gr01', import.meta.url)))
// SHA-256 of the expanded transport written by frost.py for the same season.
const seasons = [
  ['0', '18fc6be27e7c19d1f268cc7753b50abf76734cfc257c221cf8e20a79557cd7a4'],
  ['1', 'e18ec44d5ecdbb92082534f928b3f6e8101e9bf641307b014db1ef3c3654c485'],
  ['365', '2a96ee78c6cc5f65e519f8b65c8b9c38805424f069c8c2c8bfba45886e5d0bdd'],
  ['12009599006321322', 'a36d474b5daa2391ad75346af4117813fd6828121f26b11af40ce2294c638c8e'],
]

test('seasons match the separately written Python builder byte for byte, in any order', async () => {
  const g = await openGrowth(file)
  for (const [e, want] of [...seasons].reverse())
    assert.equal(createHash('sha256').update(expandSeason(g, BigInt(e))).digest('hex'), want, `season ${e}`)
})
test('the last u64 tick has a season', async () => {
  assert.equal(seasonOf(await openGrowth(file), (1n << 64n) - 1n), 12009599006321322n)
})
test('damaged files are refused', async () => {
  const edit = (at, value) => { const b = file.slice(); new DataView(b.buffer).setUint32(at, value, true); return b }
  const runs = new DataView(file.buffer, file.byteOffset).getUint32(16, true)
  for (const bad of [new Uint8Array(0), file.subarray(0, 19), file.subarray(0, file.length - 9), edit(0, 0), edit(8, 0), edit(12, 0),
    edit(12, 4000), edit(16, 0), edit(16, runs + 1), edit(16, 0xffffffff), edit(24, 0), edit(24, 0xffffffff)])
    await assert.rejects(openGrowth(bad))
})
test('the native player crosses a season boundary with bare rock and a moving sea', {skip: !process.env.PLAYER}, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'growth-'))
  t.after(() => rmSync(dir, {recursive: true, force: true}))
  const g = await openGrowth(file)
  const draw = tick => {
    writeFileSync(join(dir, 'demo.qfp.gz'), gzipSync(expandSeason(g, seasonOf(g, tick)), {level: 1}))
    return execFileSync(process.env.PLAYER, ['--seek', 'demo', String(tick)],
      {env: {...process.env, PP_PACK_DIR: dir}, maxBuffer: 6e6, stdio: ['ignore', 'pipe', 'ignore']})
  }
  const P = BigInt(g.period), land = f => { let n = 0; for (let p = 0; p < g.land.length; p++)
    if (g.land[p] && [0, 1, 2].some(c => f[4 * p + c] !== g.base[40 + 4 * p + c])) n++; return n }
  const area = g.land.reduce((a, b) => a + b, 0)
  const last = draw(5n * P - 1n), first = draw(5n * P), deep = draw(5n * P + P / 2n - 1n)
  assert.ok(land(last) < area / 50 && land(first) < area / 50)
  assert.ok(land(deep) > area * .85)
  let sea = 0
  for (let p = 0; p < g.land.length; p++) if (!g.land[p] && last.readUInt32LE(4 * p) !== first.readUInt32LE(4 * p)) sea++
  assert.ok(sea > 0 && sea < g.land.length / 2)
})
