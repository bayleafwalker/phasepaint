// Bundle a trusted ambient painting and the two Blood modules for local playback.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { openProgram } from '../../experiments/living/lifeblood/program.mjs'

const file = (name) => readFileSync(new URL(name, import.meta.url))
export async function bundle(input) {
  const compressed = readFileSync(input)
  const raw = gunzipSync(compressed, { maxOutputLength: 33554432 })
  const life = file('../../experiments/living/lifeblood/life.wasm')
  const flow = file('current.wasm')
  const program = await openProgram(life, raw)
  if (!program.clockCount || raw.readUInt32LE(24))
    throw Error('Use an ambient LFB painting with clocks and no events')
  const read = file('../../experiments/living/lifeblood/program.mjs')
    .toString()
    .replace('export async function', 'async function')
  const template = file('index.html')
    .toString()
    .replace(
      '__IDENTITY__',
      createHash('sha256').update(program.copyProgram()).digest('hex'),
    )
    .replace('/*READER*/', () => read)
  return {
    template,
    assets: [compressed, life, flow],
    width: program.width,
    height: program.height,
    format: raw.toString('ascii', 0, 4),
  }
}
