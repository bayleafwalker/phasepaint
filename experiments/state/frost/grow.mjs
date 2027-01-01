/** Expand one season of a GR01 growth file into an ordinary QFP2 transport. No DOM, no network, no history. */
import {arrivals, mix} from '../state.mjs'

const W = 1720, H = 720, CELL = 2, BANKS = 24, LANES = 16, SHADES = 16, HALF = 192, OPEN = 65535
const FIRST = HALF / LANES, WIDE = BANKS - FIRST + 1, PAIRS = FIRST * WIDE
const fail = why => { throw Error(`Invalid growth file: ${why}`) }

async function inflate(bytes, limit) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const parts = []
  let size = 0
  for (let r; !(r = await reader.read()).done;) {
    if ((size += r.value.length) > limit) { await reader.cancel(); fail('painting too large') }
    parts.push(r.value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

/** Validate once. Keep the result to open any season. */
export async function openGrowth(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 20 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'GR01') fail('header')
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const [seed, period, density, runs] = [4, 8, 12, 16].map(at => v.getUint32(at, true))
  if (!period || !density || density * 3 > 1024 || !runs || runs > W * H / 2 || 20 + 8 * runs >= bytes.length) fail('settings')
  const land = new Uint8Array(W * H)
  for (let i = 0, start = 0, end = 0; i < runs; i++) {
    start += v.getUint32(20 + 8 * i, true)
    const stop = start + v.getUint32(24 + 8 * i, true)
    if ((i && start <= end) || stop <= start || stop > W * H) fail('land')
    land.fill(1, start, stop)
    end = stop
  }
  const base = await inflate(bytes.subarray(20 + 8 * runs), 32 << 20), b = new DataView(base.buffer)
  // The writer emits the plate block, four blocks per track, then one block of empty commands, CLKS and TINT.
  const plateWords = 6 + W * H, count = b.byteLength > 40 ? b.getUint32(32, true) : 0
  const tail = base.length - 8 - 4 * (384 + 2 + 2 * count)
  if (count < 1 || count > 64 - LANES || b.getUint32(0, true) !== 0x32504651 || b.getUint32(4, true) !== 2 + 4 * count ||
      b.getUint32(8, true) !== 0 || b.getUint32(12, true) !== plateWords || b.getUint32(16, true) !== 0x31504651 ||
      b.getUint32(36, true) !== 0 || tail < 16 + 4 * plateWords || b.getUint32(tail, true) !== 0 ||
      b.getUint32(tail + 4, true) !== 386 + 2 * count) fail('painting layout')
  return {seed, period, density, land, base, count, tail}
}

export function seasonOf({period}, tick) {
  return BigInt(tick) / BigInt(period)
}

/** QFP2 bytes for season `epoch`, a BigInt. Play them on the same absolute clock. */
export function expandSeason(growth, epoch) {
  const {seed, period, density, land, base, count, tail} = growth
  const width = W / CELL, height = H / CELL
  const where = Uint8Array.from({length: width * height}, (_, i) => land[(i / width | 0) * CELL * W + i % width * CELL])
  const o = {width, height, seed, epochLength: HALF, density, where}
  const freeze = arrivals(o, epoch), thaw = arrivals({...o, seed: mix(seed, 1), density: density * 3}, epoch)

  const pos = Array.from({length: LANES}, () => []), key = Array.from({length: LANES}, () => [])
  for (let p = 0; p < W * H; p++) {
    const cell = (p / W / CELL | 0) * width + (p % W / CELL | 0), f = freeze[cell]
    if (!land[p] || f === OPEN) continue
    const lane = f % LANES, at = 40 + 4 * p
    const melt = Math.min(Math.max(Math.min(thaw[cell], HALF - 1) + HALF - lane + LANES / 2 >> 4, FIRST), BANKS - 1)
    const light = base[at] * 299 + base[at + 1] * 587 + base[at + 2] * 114
    const shade = Math.min(Math.floor((light * 115 + (mix(99, p) & 31) * 100000) / 1600000), SHADES - 1)
    pos[lane].push(p)
    key[lane].push(((f >> 4) * WIDE + melt - FIRST) * SHADES + shade)
  }
  const lanes = pos.flatMap((p, j) => p.length ? [j] : [])

  const ramp = new Uint8Array(BANKS * PAIRS * SHADES * 4)
  for (let bank = 0; bank < BANKS; bank++) for (let f = 0; f < FIRST; f++) for (let t = FIRST; t < BANKS; t++) {
    if (bank < f || bank >= t) continue
    for (let s = 0; s < SHADES; s++) for (let c = 0; c < 4; c++)
      ramp[((bank * PAIRS + f * WIDE + t - FIRST) * SHADES + s) * 4 + c] =
        [96, 122, 158, 150][c] + Math.floor(([148, 128, 96, 80][c] * s * 2 + SHADES - 1) / (2 * SHADES - 2))
  }

  const perLane = 20 + 8 + 8 + 8 + ramp.length + 384 * 4
  const size = base.length + lanes.reduce((n, j) => n + perLane + 6 * pos[j].length, 0) + 8 * lanes.length
  const out = new Uint8Array(size), v = new DataView(out.buffer)
  out.set(base.subarray(0, tail))
  let at = tail
  const word = n => { v.setUint32(at, n, true); at += 4 }
  v.setUint32(4, 2 + 4 * (count + lanes.length), true)
  v.setUint32(32, count + lanes.length, true)
  for (const j of lanes) {
    const n = pos[j].length
    for (const w of [0, 3, n, PAIRS * SHADES, BANKS, 5, n]) word(w)
    pos[j].forEach((p, i) => word(p - (i ? pos[j][i - 1] : 0)))
    word(2); word(n)
    for (const k of key[j]) { v.setUint16(at, k, true); at += 2 }
    word(0); word(ramp.length / 4 + 384)
    out.set(ramp, at); at += ramp.length
    for (let s = 0; s < 384; s++) word((Math.floor((s - j) / LANES) + BANKS) % BANKS * 16)
  }
  const clocks = tail + 8 + 384 * 4, n = count + lanes.length
  word(0); word(386 + 2 * n)
  at += 384 * 4
  out.set(base.subarray(clocks, clocks + 4 + 4 * count), at); at += 4 + 4 * count
  lanes.forEach(() => word(period))
  out.set(base.subarray(clocks + 4 + 4 * count), at); at += 4 + 4 * count
  lanes.forEach(() => word(1))
  if (at !== size) throw Error('season size mismatch')
  return out
}
