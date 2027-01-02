import {validate} from '../../experiments/living/validate.mjs'
import {renderValidated} from '../../experiments/living/render.mjs'
import {activeEvents, poseCount} from '../../experiments/living/drivers.mjs'
import {phaseIndex} from '../../experiments/living/phases.mjs'
import {lifeProfile} from '../../experiments/living/lifeblood.mjs'
import {compilePainting,paintingBakeWork,MAX_BAKE_PIXELS} from '../../experiments/living/lifeblood/painting.mjs'
import {openTimeline} from '../../experiments/living/lifeblood/program.mjs'

async function wasmBytes() {
  const url = new URL('../../experiments/living/lifeblood/life.wasm', import.meta.url)
  if (url.protocol === 'file:') return (await import('node:fs/promises')).readFile(url)
  const response = await fetch(url)
  if (!response.ok) throw Error('Cannot load Phaseblood Wasm')
  return response.arrayBuffer()
}

// compilePainting owns the spans. Supply openTimeline with a timing-only
// LFB1 index, using empty runs even for visible layers. See blood-native/life.
function timingIndex(scene) {
  const {clocks, hz} = lifeProfile(scene)
  const slot = id => clocks.findIndex(c => c.id === id)
  // Timing never reads the canvas, and larger ones do not fit an LFB1 header.
  const words = [0x3142464c, Math.min(scene.width, 1720), Math.min(scene.height, 720), hz, clocks.length,
    scene.layers.length, scene.events.length, 0xff000000]
  for (const {modulus, step, offset} of clocks) words.push(modulus, step, offset)
  for (const {clock, start, end, id} of scene.events) {
    if ([...start,...end].some(n => n > 0xffffffff)) throw RangeError('Event exceeds u32')
    words.push(slot(clock), ...start, ...end, id.length,
      ...Array.from(id.padEnd(48,'\0'), c => c.charCodeAt(0)))
  }
  for (const layer of scene.layers) {
    const count = poseCount(layer) ?? 1
    words.push(0xff000000, layer.clock ? slot(layer.clock) : 64, count)
    words.push(...Array(count + 1).fill(words.length + count + 1))
  }
  const bytes = new DataView(new ArrayBuffer(words.length * 4))
  words.forEach((word, i) => bytes.setUint32(i * 4, word, true))
  return new Uint8Array(bytes.buffer)
}

function validateInputs(scene, vectors) {
  if (validate(scene).version !== 2 || !scene.layers.length ||
      scene.width > 4096 || scene.height > 4096) throw Error('Expected nonempty Living v2 up to 4096 pixels on an edge')
  if (!Array.isArray(vectors) || !vectors.length || vectors.length > 16)
    throw RangeError('Expected 1–16 phase vectors')
  for (const phases of vectors) {
    if (!phases || typeof phases !== 'object' || Array.isArray(phases) ||
        Object.keys(phases).length !== scene.clocks.length) throw Error('Expected complete named phases')
    for (const {id} of scene.clocks) {
      const pair = phases[id]
      if (!Object.hasOwn(phases, id) || !Array.isArray(pair) || pair.length !== 2 ||
          !Number.isInteger(pair[0]) || !Number.isInteger(pair[1]) ||
          pair[0] < 0 || pair[0] >= pair[1] || pair[1] > 0xffffffff)
        throw RangeError('Expected canonical u32 phase for ' + id)
    }
  }
  if (paintingBakeWork(scene) > MAX_BAKE_PIXELS) throw RangeError('Painting exceeds Wasm bake budget')
  const work = scene.width * scene.height * scene.layers.length
  if (work > 16_000_000 || work * vectors.length > 64_000_000)
    throw RangeError('Witnesses exceed reference renderer budget')
}

const same = (a,b) => a.length === b.length && a.every((v,i) => v === b[i])

// Accept a separate reader's output so the native check can use the same oracle.
export function compareWitness(scene, phases, {rgba, poses, events}) {
  const expected = renderValidated(scene, phases)
  const held = scene.layers.map(layer => layer.clock ? phaseIndex(phases[layer.clock], poseCount(layer)) : 0)
  const active = activeEvents(scene, phases)
  const mismatch = {}
  if (expected.length !== rgba.length) mismatch.length = {expected:expected.length, actual:rgba.length}
  else {
    const at = expected.findIndex((value,i) => value !== rgba[i])
    if (at >= 0) mismatch.pixel = {
      x:(at>>2)%scene.width, y:Math.floor(at/4/scene.width), channel:'RGBA'[at%4],
      expected:expected[at], actual:rgba[at]
    }
  }
  if (!same(held, poses)) mismatch.expectedPoses = held
  if (!same(active, events)) mismatch.expectedEvents = active
  return {ok:!Object.keys(mismatch).length, phases, poses, events, mismatch}
}

export async function verifyPlayback(scene, vectors) {
  validateInputs(scene, vectors)
  scene = structuredClone(scene)
  vectors = structuredClone(vectors)
  const bytes = await wasmBytes()
  const paint = compilePainting(scene, await WebAssembly.compile(bytes))
  if (!paint) throw RangeError('Painting exceeds Wasm span budget')
  const timeline = await openTimeline(bytes, timingIndex(scene))
  const witnesses = []
  for (const phases of vectors) {
    const turns = scene.clocks.map(({id}) => phases[id])
    const rgba = paint(phases)
    const result = compareWitness(scene, phases, {rgba, ...timeline.evaluate(turns)})
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', rgba))
    result.rgbaSha256 = Array.from(digest, b => b.toString(16).padStart(2,'0')).join('')
    witnesses.push(result)
  }
  return {ok:witnesses.every(w => w.ok), backend:'life.wasm', layers:scene.layers.map(l => l.id), witnesses}
}
