'use strict'
// Runs directly against both shipped modules. No DOM, renderer or package imports.
// The ABI requires live, aligned, disjoint slices even for zero-length inputs.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

let seed = 0x7ab91236
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed
}
const words = (n, fn) => Uint32Array.from({ length: n }, (_, i) => fn(i))

function load(name) {
  const wasm = new WebAssembly.Module(fs.readFileSync(path.join(__dirname, '..', name + '.wasm')))
  assert.deepEqual(WebAssembly.Module.imports(wasm), [])
  const api = new WebAssembly.Instance(wasm).exports
  api.__wasm_call_ctors?.()
  return { name, api, base: api.memory.buffer.byteLength }
}

// Supply a guarded slab beyond the module's stack and globals. Compare every
// host word in it, including padding, untouched pixels and all three inputs.
function fixture({ name, api, base }, { pixels, offsets, keys, ramp }, pad) {
  const arrays = [pixels, offsets, keys, ramp]
  const size = arrays.reduce((n, a) => n + pad + a.length, pad)
  const { memory } = api
  const extra = base + size * 4 - memory.buffer.byteLength
  if (extra > 0) memory.grow(Math.ceil(extra / 65536))
  const slab = new Uint32Array(memory.buffer, base, size)
  const initial = words(size, i => (i ^ 0xdeadbeef))
  const args = []
  let pos = pad
  for (const a of arrays) {
    initial.set(a, pos)
    args.push(base + 4 * pos, a.length)
    pos += a.length + pad
  }

  return function verify(step, mutate) {
    const expected = initial.slice()
    for (let i = 0; i < keys.length; i++) {
      // Arithmetic model. No bit masks shared with the kernels.
      const bank = Math.floor(keys[i] / 16)
      const phase = (keys[i] + step) % 16
      expected[pad + offsets[i]] = ramp[bank * 16 + phase]
    }
    slab.set(initial)
    api.cycle(...args, step)
    if (mutate) mutate(slab, args, base)
    assert.equal(slab.length, size, 'kernel changed memory extent')
    for (let i = 0; i < size; i++) {
      if (slab[i] !== expected[i]) {
        assert.fail(name + ' mismatch at word ' + i + ', step ' + step +
          ', got ' + slab[i] + ', expected ' + expected[i])
      }
    }
  }
}

const engines = ['blood', 'rust'].map(load)
const probe = {
  pixels: Uint32Array.of(0, 0), offsets: Uint32Array.of(0),
  keys: Uint32Array.of(15), ramp: words(16, i => i + 1)
}
for (const engine of engines) {
  const verify = fixture(engine, probe, 4)
  // Establish that a bad wrap, an unrelated write, input damage and a
  // one-word overrun would each fail the check. Mutate only from JS.
  for (const fault of [
    slab => { slab[4] = 16 },
    slab => { slab[5]++ },
    (slab, args, base) => { slab[(args[2] - base) / 4]++ },
    slab => { slab[6]++ }
  ]) assert.throws(() => verify(1, fault), /mismatch at word/)
}

let cases = 0, writes = 0
function exercise(size, offsets, keys, ramp) {
  assert.equal(offsets.length, keys.length)
  assert.equal(ramp.length % 16, 0)
  assert(offsets.every(i => i < size))
  assert(keys.every(k => k < ramp.length))
  const input = { pixels: words(size, random), offsets, keys, ramp }
  for (const engine of engines) {
    const verify = fixture(engine, input, 1 + cases % 11)
    for (let step = 0; step < 16; step++) verify(step)
  }
  cases++
  writes += keys.length * 16
}

exercise(0, [], [], [])
exercise(7, [], [], [])
exercise(1, [0], [15], words(16, i => i === 0 ? 0xffffffff : 0))
// Every phase in every one of 256 complete banks. Distinct colours expose
// accidentally crossing a bank, including the last-to-first wrap.
exercise(4096, words(4096, i => 4095 - i), words(4096, i => i),
  words(4096, i => Math.imul(i, 0x9e3779b1)))
// Uint16 truncation, non-contiguous accesses and memory growth.
exercise(1720 * 720, [0, 65535, 65536, 1720 * 720 - 1],
  [0, 65535, 65536, 65551], words(65552, random))

for (let n = 0; n < 512; n++) {
  const size = 1 + random() % 1024
  const count = random() % (size + 1)
  const ramp = words(16 * (1 + random() % 256), random)
  // Include repeated offsets. The serial loop's last write wins.
  exercise(size, words(count, () => random() % size),
    words(count, () => random() % ramp.length), ramp)
}
console.log('Blood and Rust each passed', cases * 16, 'calls and', writes,
  'pixel assignments. All eight negative controls rejected.')
