// Bundle a trusted ambient painting and the two Blood modules for local playback.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { openProgram } from '../../experiments/living/lifeblood/program.mjs'

const file = (name) => readFileSync(new URL(name, import.meta.url))
export async function bundle(input, baseline, direct = false) {
  const compressed = readFileSync(input)
  const raw = gunzipSync(compressed, { maxOutputLength: 33554432 })
  const life = file('../../experiments/living/lifeblood/life.wasm')
  const flow = file('current.wasm')
  const program = await openProgram(life, raw)
  if (!program.clockCount || raw.readUInt32LE(24))
    throw Error('Use an ambient LFB painting with clocks and no events')
  const previous = []
  const identity = createHash('sha256').update(program.copyProgram())
  if (baseline) {
    const prior = readFileSync(baseline)
    const priorData = gunzipSync(prior, { maxOutputLength: 33554432 })
    const older = await openProgram(life, priorData)
    if (priorData.readUInt32LE(24))
      throw Error('Use an ambient comparison without events')
    if (
      older.width !== program.width ||
      older.height !== program.height ||
      older.hz !== program.hz ||
      JSON.stringify(older.schedule) !== JSON.stringify(program.schedule)
    )
      throw Error(
        'Comparison requires identical dimensions and clock schedules',
      )
    previous.push(prior)
    identity.update(older.copyProgram())
  }
  const read = file('../../experiments/living/lifeblood/program.mjs')
    .toString()
    .replace('export async function', 'async function')
  const template = file('index.html')
    .toString()
    .replace('__IDENTITY__', identity.digest('hex'))
    .replace('/*READER*/', () => read)
    .replace('/*CONTACT*/', () =>
      baseline || direct ? file('contact.mjs').toString() : '',
    )
  return {
    program: direct ? program : undefined,
    template: template.replace('/*EDITABLE*/false', String(direct)),
    assets: [compressed, life, flow, ...previous],
    width: program.width,
    height: program.height,
    format: raw.toString('ascii', 0, 4),
  }
}
