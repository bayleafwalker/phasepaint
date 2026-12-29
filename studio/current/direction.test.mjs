import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { openProgram } from '../../experiments/living/lifeblood/program.mjs'
import { waterDirection } from './direction.mjs'

const life = readFileSync(
  new URL('../../experiments/living/lifeblood/life.wasm', import.meta.url),
)
const a = 0xff121212,
  b = 0xff808080,
  ground = 0xff123456
async function fixture({
  period = 5,
  other = b,
  name = 'Cascade',
  spans = [
    [10, 12],
    [30, 30 + period - 2],
  ],
  multi = false,
} = {}) {
  const words = [0x3142464c, 7, 2, 12, 1, 2, 0, ground, period, 1, 0]
  for (const ink of [a, other]) {
    const header = words.length
    words.push(ink, 0, period, ...Array(period + 1).fill(0))
    for (let i = 0; i < period; i++) {
      words[header + 3 + i] = words.length
      if (multi || (i % 3 === 0 ? ink === a : i % 3 === 1 && ink === other))
        words.push(0, 7, 1720, 1727)
    }
    words[header + 3 + period] = words.length
  }
  const bytes = new Uint8Array(new Uint32Array(words).buffer)
  const program = await openProgram(life, bytes)
  const report = { anchors: { regions: [{ name }] }, passages: [{ spans }] }
  return {
    bytes,
    editor: waterDirection(
      program,
      report,
      (period === 5 ? 'a' : 'b').repeat(64),
    ),
  }
}
test('128 adversarial overlapping edits agree with a dense oracle across row ends, swaps and the wrap', async () => {
  const { editor: e, bytes } = await fixture()
  assert.deepEqual(e.compile(e.apply([])), bytes)
  const states = [a, b, ground, a, b].map((ink) => Array(14).fill(ink))
  const strokes = []
  for (let i = 0; i < 128; i++) {
    const x = (i * 17 + 2) % 7,
      y = (i >> 2) % 2,
      pose = (i * 7 + 1) % 5,
      k = 7 * y + x
    const op = ['swap', 'ground', 'paint', 'paint'][i % 4],
      ink = op === 'paint' ? (i % 2 ? a : b) : null
    strokes.push(e.mark(x, y, pose, op, ink))
    if (op === 'swap') {
      const other = states[(pose + 1) % 5]
      ;[states[pose][k], other[k]] = [other[k], states[pose][k]]
    } else states[pose][k] = ink ?? ground
  }
  const result = e.apply(strokes)
  const program = await openProgram(life, e.compile(result))
  for (let t = 0; t < 5; t++)
    assert.deepEqual([...new Uint32Array(program.draw(t).buffer)], states[t])
  assert.equal(
    result.rows.reduce((sum, row) => sum + (row.survives?.length ?? 0), 0),
    result.surviving,
  )
  assert.throws(() => e.apply([...strokes, strokes[0]]))
})
test('overlap, cancellation and repeated assignments have distinct attribution', async () => {
  const { editor: e } = await fixture()
  const touch = (ink) => e.mark(1, 1, 0, 'paint', ink)
  const result = e.apply([touch(b), touch(b)])
  assert.equal(result.surviving, 1)
  assert.deepEqual(result.rows[0].survives, [0])
  assert.equal(result.rows[1].survives, undefined)
  assert.equal(e.apply([touch(b), touch(a)]).surviving, 0)
})
test('replacement preserves passage-relative location, reselects nearest ink and detects missing bindings', async () => {
  const { editor: e } = await fixture()
  const mark = e.mark(3, 0, 4, 'paint', b)
  const draft = e.archive([mark])
  const { editor: next } = await fixture({ period: 10, other: b + 1 })
  const result = next.apply(next.unpack(draft))
  const r = result.rows[0]
  assert(r.remixed && r.shifted && r.carried)
  assert.equal(r.pose, 8)
  const program = await openProgram(life, next.compile(result))
  assert.equal(new Uint32Array(program.draw(8).buffer)[3], b + 1)
  for (const config of [
    { name: 'Ice' },
    { spans: [[1, 6]] },
    { multi: true },
  ]) {
    const { editor: missing } = await fixture(config)
    const pending = missing.apply(missing.unpack(draft))
    assert.equal(pending.unresolved, 1)
    assert.equal(pending.surviving, 0)
  }
  for (const bad of [
    { offset: 3 },
    { ink: 1 },
    { part: -1 },
    { x: 7 },
    { source: 'x' },
    { op: 'erase' },
  ]) {
    assert.throws(() =>
      next.unpack({ ...draft, strokes: [{ ...mark, ...bad }] }),
    )
  }
})
