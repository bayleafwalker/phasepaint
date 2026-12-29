// Stream comparisons so full-resolution review never retains a whole movie.
import {spawn} from 'node:child_process'
import {readFileSync, statSync} from 'node:fs'
import {resolve} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'

const [directory, frames = '96'] = process.argv.slice(2)
const count = Number(frames)
if (!directory || !Number.isInteger(count) || count < 1 || count > 10000 || !process.env.PLAYER)
  throw Error('Set PLAYER and supply a pack directory and 1..10000 frames')
const file = resolve(directory, 'demo.qfp.gz')
if (statSync(file).size > 34 * 1024**2) throw Error('Oversized pack')
const program = await openProgram(
  readFileSync(new URL('../../experiments/living/lifeblood/life.wasm', import.meta.url)),
  gunzipSync(readFileSync(file), {maxOutputLength: 32 * 1024**2}))
const player = spawn(process.env.PLAYER, ['--crop-stream', 'demo', String(count)], {
  env: {...process.env, PP_PACK_DIR: resolve(directory)}, stdio: ['ignore', 'pipe', 'inherit']
})
const done = new Promise(resolve => {
  player.once('error', resolve)
  player.once('close', code => resolve(code === 0 ? null : Error('Native exit '+code)))
})
const frame = Buffer.alloc(program.width * program.height * 4)
let at = 0, tick = 0
try {
  for await (const chunk of player.stdout) {
    for (let pos = 0; pos < chunk.length;) {
      const n = Math.min(chunk.length-pos, frame.length-at)
      chunk.copy(frame, at, pos, pos+n)
      pos += n
      at += n
      if (at !== frame.length) continue
      const wasm = program.draw(tick)
      if (!frame.equals(Buffer.from(wasm.buffer, wasm.byteOffset, wasm.byteLength))) {
        const pixel = frame.findIndex((value, i) => value !== wasm[i]) >> 2
        throw Error(`Sample ${tick}, pixel ${pixel % program.width},${Math.floor(pixel/program.width)} differs`)
      }
      at = 0
      tick++
    }
  }
  const error = await done
  if (error) throw error
  if (tick !== count || at) throw Error('Wrong native frame count')
  console.log(`${tick} native and Wasm frames agree at ${program.width} × ${program.height}`)
} finally {
  if (player.exitCode === null) player.kill()
}
