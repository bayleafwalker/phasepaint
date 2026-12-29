import assert from 'node:assert/strict'
import test from 'node:test'
import { waterCamera } from './camera.mjs'

const width = 67,
  height = 53
function fixture(
  id,
  dx = 0,
  dy = 0,
  texture = (x, y) => (x * 89 + y * 59 + x * y * 3) % 191,
) {
  const program = {
    width,
    height,
    schedule: [[12, 1, 0]],
    drawPhases() {
      const out = new Uint8Array(4 * width * height)
      for (let i = 0; i < width * height; i++) {
        const x = (i % width) - dx,
          y = Math.floor(i / width) - dy
        out.fill(texture(x, y), i * 4, i * 4 + 3)
      }
      return out
    },
  }
  return waterCamera(
    program,
    {
      archive: (strokes) => ({ width, height, strokes }),
      unpack: (d) => d.strokes,
    },
    id.repeat(64),
  )
}
const brush = [{ x: 22, y: 25 }]
test('mean patch recovers an exact displacement, preserving a manual offset across two replacements', () => {
  const from = fixture('a'),
    to = fixture('b', 12, -7)
  const draft = from.save(brush)
  const row = to.prepare(draft).rows[0]
  assert.deepEqual([row.target.x, row.target.y, row.reason], [34, 18, ''])
  row.target.x--
  const adjusted = to.save([row.target])
  const restored = to.prepare(adjusted)
  assert(restored.same)
  assert.equal(restored.rows[0].target.x, 33)
  assert.equal(from.prepare(adjusted).rows[0].target.x, 21)
})
test('flat, repeated, range-limit and missing source evidence require review', () => {
  for (const [texture, offset, reason] of [
    [() => 40, 0, /Low detail/],
    [(x, y) => ((x + y) % 2) * 100, 0, /Ambiguous/],
    [undefined, 20, /Search boundary/],
  ]) {
    const from = fixture('a', 0, 0, texture),
      to = fixture('b', offset, 0, texture)
    assert.match(to.prepare(from.save(brush)).rows[0].reason, reason)
  }
  assert.match(
    fixture('b').prepare({ format: 'water-edge-1', strokes: brush }).rows[0]
      .reason,
    /No camera/,
  )
})
test('reject corrupt patch payload, count and coordinates', () => {
  const e = fixture('a')
  for (const corrupt of [
    { patches: [] },
    { source: 'x' },
    { patches: [{ x: 1, y: 2, data: '!'.repeat(772) }] },
  ]) {
    assert.throws(() => e.prepare({ ...e.save(brush), ...corrupt }))
  }
  assert.throws(() => e.save([{ x: -1, y: 0 }]))
})
test('a nearby consensus proposes a shift for a blank patch but repeated strokes cannot outvote it', () => {
  const texture = (x, y) => (x < 28 ? 10 : (x * 89 + y * 59 + x * y * 3) % 191)
  const from = fixture('a', 0, 0, texture),
    to = fixture('b', 6, 0, texture)
  const blank = { x: 14, y: 25 },
    a = { x: 36, y: 13 }
  const run = (refs) => to.prepare(from.save([blank, ...refs])).rows[0]
  assert.equal(run([a, a, a]).support, undefined)
  const row = run([a, { x: 38, y: 26 }, { x: 40, y: 39 }])
  assert.equal(row.support, 3)
  assert.equal(row.target.x, 20)
  assert.match(row.reason, /Low detail/)
})
