const slug = /^[a-z][a-z0-9-]{0,47}$/
const u32 = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff
const residue = n => typeof n === 'bigint' && n >= 0n && n <= 0xffffffffn ? Number(n) : n

/** Wrap the same unsigned integer clock kernel used by the native Phasepaint Player. */
export async function createRuntime(bytes) {
  const {instance,module} = await WebAssembly.instantiate(bytes)
  const {phase, slot} = instance.exports
  if (typeof phase !== 'function' || typeof slot !== 'function') throw Error('Missing Lifeblood exports')
  return {
    module,
    sample(clocks, t) {
      if (Number.isSafeInteger(t)) t = BigInt(t)
      if (typeof t !== 'bigint' || t < 0n || t > 0xffffffffffffffffn)
        throw RangeError('Sample must be a nonnegative safe integer or u64 BigInt')
      if (!Array.isArray(clocks) || clocks.length > 64) throw RangeError('Expected at most 64 clocks')
      const result = {}
      for (const clock of clocks) {
        const {id, modulus, step, offset} = clock ?? {}
        if (typeof id !== 'string' || !slug.test(id) || Object.hasOwn(result,id))
          throw Error('Expected distinct clock ids')
        if (!u32(modulus) || !u32(step) || !u32(offset)) throw RangeError('Expected u32 clock fields')
        // JavaScript receives an i32 even when the Wasm result is unsigned.
        const n = phase(t, modulus, step, offset) >>> 0
        if (n >= modulus) throw RangeError('Step and offset must be below the modulus')
        result[id] = [BigInt(n), BigInt(modulus)]
      }
      return result
    },
    slot(turn, count) {
      if (!Array.isArray(turn) || turn.length !== 2) throw TypeError('Expected [numerator, denominator]')
      const n = residue(turn[0]), d = residue(turn[1])
      if (!u32(n) || !u32(d) || !u32(count)) throw RangeError('Expected u32 phase and slot count')
      const index = slot(n,d,count) >>> 0
      if (index >= count) throw RangeError('Expected a phase in [0,1) and 1–4096 slots')
      return index
    }
  }
}
