const MAX_U64 = (1n << 64n) - 1n

export function mix(a, b) {
  let v = (a ^ Math.imul(b, 0x9e3779b1)) >>> 0
  v = Math.imul(v ^ (v >>> 16), 0x85ebca6b) >>> 0
  v = Math.imul(v ^ (v >>> 13), 0xc2b2ae35) >>> 0
  return (v ^ (v >>> 16)) >>> 0
}

function checkKernel(kernel) {
  if (!Array.isArray(kernel) || kernel.length % 2 === 0)
    throw new RangeError('kernel must have an odd number of offsets')
}

export function linearStep(state, grid, kernel) {
  checkKernel(kernel)
  return linearAt(state, grid, kernel, 1n)
}

export function linearAt(state, grid, kernel, t) {
  checkKernel(kernel)
  if (typeof t !== 'bigint' || t < 0n || t > MAX_U64)
    throw new RangeError('step must be an unsigned 64-bit integer')
  const {width: w, height: h} = grid
  const n = w * h
  let cur = state
  let owned = false
  for (let bit = 0; bit < 64; bit++) {
    if (((t >> BigInt(bit)) & 1n) === 0n) continue
    const sx = Number((1n << BigInt(bit)) % BigInt(w))
    const sy = Number((1n << BigInt(bit)) % BigInt(h))
    const shifted = []
    for (const [dx, dy] of kernel) {
      const ox = ((((dx % w) * sx) % w) + w) % w
      const oy = ((((dy % h) * sy) % h) + h) % h
      shifted.push([ox, oy])
    }
    const out = new Uint8Array(n)
    for (const [ox, oy] of shifted) {
      for (let y = 0; y < h; y++) {
        let yy = y - oy
        if (yy < 0) yy += h
        const row = y * w
        const srcRow = yy * w
        for (let x = 0; x < w; x++) {
          let xx = x - ox
          if (xx < 0) xx += w
          out[row + x] ^= cur[srcRow + xx] & 1
        }
      }
    }
    cur = out
    owned = true
  }
  return owned ? cur : state.slice()
}

function stepBlock(out, src, w, h, off) {
  const hw = w >> 1, hh = h >> 1
  for (let by = 0; by < hh; by++) {
    const y0 = 2 * by + off
    const y1 = y0 + 1 === h ? 0 : y0 + 1
    const r0 = y0 * w, r1 = y1 * w
    for (let bx = 0; bx < hw; bx++) {
      const x0 = 2 * bx + off
      const x1 = x0 + 1 === w ? 0 : x0 + 1
      const ia = r0 + x0, ib = r0 + x1, ic = r1 + x0, id = r1 + x1
      const a = src[ia], b = src[ib], c = src[ic], d = src[id]
      const count = a + b + c + d
      if (count === 2) {
        out[ia] = a; out[ib] = b; out[ic] = c; out[id] = d
      } else if (count === 3) {
        out[ia] = 1 - d; out[ib] = 1 - c; out[ic] = 1 - b; out[id] = 1 - a
      } else {
        out[ia] = 1 - a; out[ib] = 1 - b; out[ic] = 1 - c; out[id] = 1 - d
      }
    }
  }
}

function backBlock(out, src, w, h, off) {
  const hw = w >> 1, hh = h >> 1
  for (let by = 0; by < hh; by++) {
    const y0 = 2 * by + off
    const y1 = y0 + 1 === h ? 0 : y0 + 1
    const r0 = y0 * w, r1 = y1 * w
    for (let bx = 0; bx < hw; bx++) {
      const x0 = 2 * bx + off
      const x1 = x0 + 1 === w ? 0 : x0 + 1
      const ia = r0 + x0, ib = r0 + x1, ic = r1 + x0, id = r1 + x1
      const a = src[ia], b = src[ib], c = src[ic], d = src[id]
      const count = a + b + c + d
      if (count === 2) {
        out[ia] = a; out[ib] = b; out[ic] = c; out[id] = d
      } else if (count === 1) {
        out[ia] = 1 - d; out[ib] = 1 - c; out[ic] = 1 - b; out[id] = 1 - a
      } else {
        out[ia] = 1 - a; out[ib] = 1 - b; out[ic] = 1 - c; out[id] = 1 - d
      }
    }
  }
}

function parity(t) {
  if (typeof t === 'bigint') {
    if (t < 0n) throw new RangeError('step must be non-negative')
    return Number(t & 1n)
  }
  if (!Number.isInteger(t) || t < 0) throw new RangeError('step must be a non-negative integer')
  return t & 1
}

function checkGrid(grid) {
  if ((grid.width & 1) || (grid.height & 1))
    throw new RangeError('block grid dimensions must be even')
}

export function blockStep(state, grid, t) {
  checkGrid(grid)
  const out = new Uint8Array(state.length)
  stepBlock(out, state, grid.width, grid.height, parity(t))
  return out
}

export function blockBack(state, grid, t) {
  checkGrid(grid)
  const out = new Uint8Array(state.length)
  backBlock(out, state, grid.width, grid.height, parity(t))
  return out
}

export function makeLadder(start, grid, {every, length}) {
  checkGrid(grid)
  if (!Number.isInteger(every) || every < 1) throw new RangeError('every must be positive')
  if (!Number.isInteger(length) || length < 1) throw new RangeError('length must be positive')
  const last = Math.ceil((length - 1) / every)
  const rungs = [start.slice()]
  const w = grid.width, h = grid.height
  let cur = start.slice()
  let next = new Uint8Array(start.length)
  for (let t = 0, k = 1; k <= last; t++) {
    stepBlock(next, cur, w, h, t & 1)
    const tmp = cur
    cur = next
    next = tmp
    if (t + 1 === k * every) {
      rungs.push(cur.slice())
      k++
    }
  }
  return {grid: {width: w, height: h}, every, length, rungs}
}

export function ladderAt(ladder, t) {
  let at
  if (typeof t === 'bigint') {
    if (t < 0n || t >= BigInt(ladder.length)) throw new RangeError('step out of range')
    at = Number(t)
  } else {
    if (!Number.isInteger(t) || t < 0 || t >= ladder.length) throw new RangeError('step out of range')
    at = t
  }
  const {grid, every, rungs} = ladder
  const loIdx = Math.floor(at / every)
  const loT = loIdx * every
  let rungT = loT, rungIdx = loIdx
  const hiT = (loIdx + 1) * every
  if (loIdx + 1 < rungs.length && hiT - at < at - loT) {
    rungT = hiT
    rungIdx = loIdx + 1
  }
  const rung = rungs[rungIdx]
  let steps = Math.abs(at - rungT)
  let state = rung.slice()
  if (at > rungT) {
    for (let k = rungT; k < at; k++) state = blockStep(state, grid, BigInt(k))
  } else if (at < rungT) {
    for (let k = rungT - 1; k >= at; k--) state = blockBack(state, grid, BigInt(k))
  }
  return {state, steps}
}

function buildArrivals(o, e) {
  const {width: w, height: h, seed, epochLength: E, density, where} = o
  if (!Number.isInteger(E) || E < 1 || E > 65535)
    throw new RangeError('epochLength must be 1..65535')
  if (typeof e !== 'bigint' || e < 0n || e > MAX_U64)
    throw new RangeError('epoch must be an unsigned 64-bit integer')
  const n = w * h
  const s = mix(mix(seed, Number(e & 0xffffffffn)), Number((e >> 32n) & 0xffffffffn))
  const result = new Uint16Array(n).fill(65535)
  const frozen = new Uint8Array(n)
  const base = new Uint32Array(n)
  const add = new Int32Array(n)
  let frozenCount = 0
  // `where` confines growth: cells outside it never open.
  const room = where ? where.reduce((a, b) => a + b, 0) : n
  for (let i = 0; i < n; i++) {
    const b = mix(s, i)
    base[i] = b
    if ((!where || where[i]) && b % 1024 < density) {
      frozen[i] = 1
      result[i] = 0
      frozenCount++
    }
  }
  for (let m = 1; m < E && frozenCount < room; m++) {
    let added = 0
    for (let y = 0; y < h; y++) {
      const row = y * w
      const up = (y === 0 ? h - 1 : y - 1) * w
      const down = (y + 1 === h ? 0 : y + 1) * w
      for (let x = 0; x < w; x++) {
        const i = row + x
        if (frozen[i] || (where && !where[i])) continue
        const left = x === 0 ? w - 1 : x - 1
        const right = x + 1 === w ? 0 : x + 1
        const c = frozen[row + left] + frozen[row + right] + frozen[up + x] + frozen[down + x]
        if (c > 0 && (mix(base[i], m) & 15) < c) {
          add[added++] = i
          result[i] = m
        }
      }
    }
    for (let k = 0; k < added; k++) {
      frozen[add[k]] = 1
      frozenCount++
    }
  }
  return result
}

// Keep the latest epoch per options object, so long playback holds one map.
const latest = new WeakMap()

function cachedArrivals(o, e) {
  const key = [o.width, o.height, o.seed, o.epochLength, o.density, e].join()
  let entry = latest.get(o)
  if (entry?.key !== key) latest.set(o, entry = {key, map: buildArrivals(o, e)})
  return entry.map
}

export function arrivals(o, e) {
  return buildArrivals(o, e)
}

export function growthAt(o, T) {
  if (typeof T !== 'bigint' || T < 0n || T > MAX_U64)
    throw new RangeError('step must be an unsigned 64-bit integer')
  const E = BigInt(o.epochLength)
  const e = T / E
  const n = Number(T % E)
  const arrival = cachedArrivals(o, e)
  const out = new Uint8Array(arrival.length)
  for (let i = 0; i < arrival.length; i++) out[i] = +(arrival[i] <= n)
  return out
}

/** Critters inverts the whole field each step. Undo that on odd steps before display. */
export function blockView(state, t) {
  return parity(t) ? state.map(v => v ^ 1) : state
}

/** Two arrival maps per season: when each cell freezes and when it thaws, or 65535 for never. */
export function season(o, e) {
  if (!Number.isInteger(o.epochLength) || o.epochLength < 2 || o.epochLength % 2)
    throw new RangeError('epochLength must be even')
  const half = o.epochLength / 2, part = {...o, epochLength: half}
  const freeze = buildArrivals(part, e)
  const thaw = buildArrivals({...part, seed: mix(o.seed, 1)}, e).map(a => a === 65535 ? a : a + half)
  return {freeze, thaw}
}

export function seasonAt({freeze, thaw}, n) {
  return Uint8Array.from(freeze, (a, i) => +(a <= n && n < thaw[i]))
}
