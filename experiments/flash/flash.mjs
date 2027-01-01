// Exhaustive flash analysis for decoded LFB1 programs (experiments/flash/DEFINITION.md).
const THRESH = 0.1 - 1e-12
const DARK = 0.8
const MAX_PERIOD = 4_000_000

function gcd(a, b) {
  while (b) [a, b] = [b, a % b]
  return a
}
function gcdBig(a, b) {
  while (b) [a, b] = [b, a % b]
  return a
}

function linearize(c) {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
function luminance(ink) {
  const r = linearize(ink & 255)
  const g = linearize((ink >>> 8) & 255)
  const b = linearize((ink >>> 16) & 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function bruteTransitions(ls) {
  const n = ls.length
  const up = new Uint16Array(n)
  const down = new Uint16Array(n)
  let best = 0
  for (let b = 0; b < n; b++) {
    for (let a = 0; a < b; a++) {
      const x = ls[a], y = ls[b]
      if (Math.abs(x - y) < THRESH || Math.min(x, y) >= DARK) continue
      if (y > x) {
        const v = down[a] + 1
        if (v > up[b]) up[b] = v
      } else {
        const v = up[a] + 1
        if (v > down[b]) down[b] = v
      }
      if (up[b] > best) best = up[b]
      if (down[b] > best) best = down[b]
    }
  }
  return best
}

// Exact O(n log m) DP over compressed luminance values. Uses the same
// comparisons as the quadratic definition so boundary cases agree exactly.
function fastTransitions(ls) {
  const n = ls.length
  if (n < 2) return 0
  const sorted = [...new Set(ls)].sort((a, b) => a - b)
  const m = sorted.length
  if (m < 2) return 0
  const coord = new Map()
  for (let i = 0; i < m; i++) coord.set(sorted[i], i)
  let cap80 = 0
  while (cap80 < m && sorted[cap80] < DARK) cap80++
  let size = 1
  while (size < m) size <<= 1
  const downTree = new Int32Array(size * 2).fill(-1)
  const upTree = new Int32Array(size * 2).fill(-1)
  const update = (tree, pos, val) => {
    let i = size + pos
    if (tree[i] >= val) return
    tree[i] = val
    for (i >>= 1; i; i >>= 1) {
      const v = tree[i << 1] > tree[i << 1 | 1] ? tree[i << 1] : tree[i << 1 | 1]
      if (tree[i] === v) break
      tree[i] = v
    }
  }
  const query = (tree, l, r) => {
    if (l >= r) return -1
    let res = -1
    for (l += size, r += size; l < r; l >>= 1, r >>= 1) {
      if (l & 1) { if (tree[l] > res) res = tree[l]; l++ }
      if (r & 1) { if (tree[--r] > res) res = tree[r] }
    }
    return res
  }
  let best = 0
  for (let b = 0; b < n; b++) {
    const y = ls[b]
    let up = 0, down = 0
    // Up edge: source x must be below 0.8 and y - x >= THRESH.
    let lo = 0, hi = cap80
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (y - sorted[mid] >= THRESH) lo = mid + 1
      else hi = mid
    }
    if (lo > 0) {
      const v = query(downTree, 0, lo)
      if (v >= 0) up = v + 1
    }
    // Down edge: destination y must be below 0.8 and x - y >= THRESH.
    if (y < DARK) {
      let l = 0, r = m
      while (l < r) {
        const mid = (l + r) >> 1
        if (sorted[mid] - y >= THRESH) r = mid
        else l = mid + 1
      }
      if (l < m) {
        const v = query(upTree, l, m)
        if (v >= 0) down = v + 1
      }
    }
    if (up > best) best = up
    if (down > best) best = down
    const c = coord.get(y)
    update(downTree, c, down)
    update(upTree, c, up)
  }
  return best
}

export function transitions(luminances) {
  return luminances.length <= 64
    ? bruteTransitions(luminances)
    : fastTransitions(luminances)
}

function chainLength(ls) {
  const n = ls.length
  if (n < 2) return 0
  if (n === 2) {
    const d = ls[0] - ls[1]
    return (Math.abs(d) >= THRESH && Math.min(ls[0], ls[1]) < DARK) ? 1 : 0
  }
  if (n <= 48) return bruteTransitions(ls)
  return fastTransitions(ls)
}

function parseProgram(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (u8.byteLength < 4 || u8[0] !== 0x4c || u8[1] !== 0x46 ||
      u8[2] !== 0x42 || u8[3] !== 0x31)
    throw new Error('Invalid LFB1 header magic')
  if (u8.byteLength < 32 || u8.byteLength % 4)
    throw new Error('Invalid LFB1: bad length')
  let w
  if ((u8.byteOffset & 3) === 0)
    w = new Uint32Array(u8.buffer, u8.byteOffset, u8.byteLength / 4)
  else {
    const copy = new Uint8Array(u8.byteLength)
    copy.set(u8)
    w = new Uint32Array(copy.buffer)
  }
  const width = w[1], height = w[2], hz = w[3], clockCount = w[4]
  const layerCount = w[5], eventCount = w[6], ground = w[7]
  if (width < 1 || width > 1720 || height < 1 || height > 720 ||
      hz < 1 || hz > 1000 || clockCount > 64 || layerCount < 1 ||
      layerCount > 64 || eventCount > 64)
    throw new Error('Invalid LFB1 header fields')

  let at = 8
  const clocks = []
  for (let i = 0; i < clockCount; i++) {
    if (at + 3 > w.length) throw new Error('Invalid LFB1: missing clock')
    const D = w[at], S = w[at + 1], O = w[at + 2]
    if (!(D > 0) || S >= D || O >= D) throw new Error('Invalid LFB1 clock')
    const db = BigInt(D), pb = db / gcdBig(db, BigInt(S))
    clocks.push({ D, S, O, period: Number(pb) })
    at += 3
  }
  at += 54 * eventCount
  if (at > w.length) throw new Error('Invalid LFB1: missing event')

  let J = 1n
  for (const c of clocks) {
    const p = BigInt(c.period)
    J = J / gcdBig(J, p) * p
    if (J > BigInt(MAX_PERIOD))
      throw new Error(`Joint period ${J} exceeds 4,000,000 samples (limit ${MAX_PERIOD})`)
  }
  const period = Number(J)

  const layers = []
  for (let li = 0; li < layerCount; li++) {
    const A = at
    if (A + 3 > w.length) throw new Error('Invalid LFB1: missing layer')
    const ink = w[A], clock = w[A + 1], P = w[A + 2]
    if (P < 1 || P > 4096) throw new Error('Invalid LFB1 layer pose count')
    if (clock === 64 ? P !== 1 : clock >= clockCount)
      throw new Error('Invalid LFB1 layer clock')
    const uAt = A + 3
    if (uAt + P + 1 > w.length) throw new Error('Invalid LFB1: missing pose offsets')
    const poses = []
    for (let j = 0; j < P; j++) {
      const start = w[uAt + j], end = w[uAt + j + 1]
      if (start > end || end > w.length || ((end - start) & 1))
        throw new Error('Invalid LFB1 pose offsets')
      const runs = []
      for (let k = start; k < end; k += 2) {
        const a = w[k], b = w[k + 1]
        if (a >= b) throw new Error('Invalid LFB1 span')
        runs.push(a, b)
      }
      poses.push(runs)
    }
    at = w[uAt + P]
    layers.push({ li, ink, clock, P, poses })
  }

  return { width, height, hz, period, clocks, ground, layers }
}

function maxCyclicOnes(chg, pc, hz) {
  let total = 0
  for (let i = 0; i < pc; i++) total += chg[i]
  if (total === 0) return 0
  const q = Math.floor(hz / pc), r = hz % pc
  let best = 0
  if (r) {
    let cur = 0
    for (let i = 0; i < r; i++) cur += chg[i]
    best = cur
    for (let i = 1; i < pc; i++) {
      let a = i + r - 1
      if (a >= pc) a -= pc
      cur += chg[a] - chg[i - 1]
      if (cur > best) best = cur
    }
  }
  return q * total + best
}

export function analyse(decodedBytes, { perPixel = false } = {}) {
  const prog = parseProgram(decodedBytes)
  const { width, height, hz, period: J, clocks, ground, layers } = prog
  const N = width * height

  // Assign compact ink ids; derive luminances once per distinct ink.
  const inkIds = new Map(), inkWords = [], inkIdOf = ink => {
    let id = inkIds.get(ink)
    if (id === undefined) {
      id = inkWords.length
      inkIds.set(ink, id)
      inkWords.push(ink)
    }
    return id
  }
  const groundId = inkIdOf(ground)
  for (const l of layers) l.inkId = inkIdOf(l.ink)
  const lumOfId = inkWords.map(luminance)

  // Per-pixel list of covering layers with a BigInt mask of poses.
  const cover = new Array(N)
  const addCover = (p, li, mask) => {
    const a = cover[p]
    if (a) a.push(li, mask)
    else cover[p] = [li, mask]
  }
  for (const layer of layers) {
    const { li, P, poses } = layer
    if (P === 1) {
      const runs = poses[0]
      for (let r = 0; r < runs.length; r += 2) {
        const a = runs[r], b = runs[r + 1]
        const y = Math.floor(a / 1720), x = a % 1720
        let p = y * width + x
        const len = b - a
        for (let k = 0; k < len; k++, p++) addCover(p, li, 1n)
      }
    } else {
      const masks = new Map()
      for (let j = 0; j < P; j++) {
        const bit = 1n << BigInt(j)
        const runs = poses[j]
        for (let r = 0; r < runs.length; r += 2) {
          const a = runs[r], b = runs[r + 1]
          const y = Math.floor(a / 1720), x = a % 1720
          let p = y * width + x
          const len = b - a
          for (let k = 0; k < len; k++, p++)
            masks.set(p, (masks.get(p) ?? 0n) | bit)
        }
      }
      for (const [p, m] of masks) addCover(p, li, m)
    }
  }

  // Pixels sharing the same relevant-layer coverage share exact and bound.
  const sigMap = new Map(), sigs = []
  const pixelSig = new Int32Array(N)
  for (let p = 0; p < N; p++) {
    const a = cover[p]
    let rel = null
    if (a) {
      let f = -1
      for (let k = a.length - 2; k >= 0; k -= 2)
        if (layers[a[k]].clock === 64) { f = k; break }
      rel = f >= 0 ? a.slice(f) : a
    }
    let key = ''
    if (rel && rel.length) {
      const parts = []
      for (let k = 0; k < rel.length; k += 2)
        parts.push(rel[k] + ':' + rel[k + 1].toString(36))
      key = parts.join(',')
    }
    let sid = sigMap.get(key)
    if (sid === undefined) {
      sid = sigs.length
      sigMap.set(key, sid)
      const entries = []
      if (rel) for (let k = 0; k < rel.length; k += 2)
        entries.push({ li: rel[k], mask: rel[k + 1] })
      sigs.push({ rel: entries, count: 0, rep: p })
    }
    sigs[sid].count++
    pixelSig[p] = sid
  }

  // Clock slot schedules and per-(layer, coverage-mask) activity/toggle arrays.
  const slotCache = new Map()
  const stateByLayer = layers.map(() => new Map())
  const getState = (li, mask) => {
    const map = stateByLayer[li]
    let st = map.get(mask)
    if (st) return st
    const layer = layers[li]
    if (layer.clock === 64) {
      st = { pc: 1, active: Uint8Array.of(1), toggle: Uint8Array.of(0), changes: 0 }
      map.set(mask, st)
      return st
    }
    const c = layer.clock, pc = clocks[c].period
    const skey = c + ':' + layer.P
    let slots = slotCache.get(skey)
    if (!slots) {
      const { D, S, O } = clocks[c]
      slots = new Uint16Array(pc)
      let n = O
      for (let t = 0; t < pc; t++) {
        slots[t] = Math.floor(n * layer.P / D)
        n += S
        if (n >= D) n -= D
      }
      slotCache.set(skey, slots)
    }
    const active = new Uint8Array(pc)
    if (mask < 0x100000000n) {
      const mn = Number(mask)
      for (let t = 0; t < pc; t++) active[t] = (mn >>> slots[t]) & 1
    } else {
      for (let t = 0; t < pc; t++)
        active[t] = Number((mask >> BigInt(slots[t])) & 1n)
    }
    const toggle = new Uint8Array(pc)
    let changes = 0
    for (let t = 0; t < pc; t++) {
      const next = t + 1 === pc ? 0 : t + 1
      if (active[t] !== active[next]) { toggle[t] = 1; changes++ }
    }
    st = { pc, active, toggle, changes }
    map.set(mask, st)
    return st
  }

  const buildRuns = sig => {
    const rel = sig.rel
    if (!rel.length) return { starts: [0], vals: [groundId] }
    const fixed0 = layers[rel[0].li].clock === 64
    if (rel.length === 1 && fixed0)
      return { starts: [0], vals: [layers[rel[0].li].inkId] }
    const firstMoving = fixed0 ? 1 : 0
    const states = new Array(rel.length)
    const inks = new Array(rel.length)
    for (let k = 0; k < rel.length; k++) {
      inks[k] = layers[rel[k].li].inkId
      states[k] = layers[rel[k].li].clock === 64
        ? null : getState(rel[k].li, rel[k].mask)
    }
    const lowInk = fixed0 ? inks[0] : groundId
    const starts = [0], vals = []
    let prev = -1
    for (let t = 0; t < J; t++) {
      let v = lowInk
      for (let k = rel.length - 1; k >= firstMoving; k--) {
        const st = states[k]
        if (st.active[t % st.pc]) { v = inks[k]; break }
      }
      if (t === 0) { prev = v; vals.push(v) }
      else if (v !== prev) { starts.push(t); vals.push(v); prev = v }
    }
    if (vals.length > 1 && vals[vals.length - 1] === vals[0]) {
      starts.shift()
      vals.shift()
    }
    return { starts, vals }
  }

  const boundOf = sig => {
    const rel = sig.rel
    if (!rel.length) return 0
    const fixed0 = layers[rel[0].li].clock === 64
    const firstMoving = fixed0 ? 1 : 0
    const byClock = new Map()
    for (let k = firstMoving; k < rel.length; k++) {
      const { li, mask } = rel[k]
      const c = layers[li].clock
      if (c === 64) continue
      const st = getState(li, mask)
      if (!st.changes) continue
      let arr = byClock.get(c)
      if (!arr) byClock.set(c, arr = [])
      arr.push(st)
    }
    let bound = 0
    for (const [c, arr] of byClock) {
      const pc = clocks[c].period
      let chg
      if (arr.length === 1) chg = arr[0].toggle
      else {
        chg = new Uint8Array(pc)
        for (const st of arr) {
          const tg = st.toggle
          for (let t = 0; t < pc; t++) chg[t] |= tg[t]
        }
      }
      bound += maxCyclicOnes(chg, pc, hz)
    }
    return bound
  }

  // Group aligned colour series across signatures for exact work.
  const seriesMap = new Map(), series = []
  const sigSeries = new Int32Array(sigs.length)
  for (let si = 0; si < sigs.length; si++) {
    const sig = sigs[si]
    const { starts, vals } = buildRuns(sig)
    const key = starts.join(',') + '|' + vals.join(',')
    let sid = seriesMap.get(key)
    if (sid === undefined) {
      sid = series.length
      seriesMap.set(key, sid)
      series.push({
        starts, lums: vals.map(id => lumOfId[id]),
        weight: 0, rep: sig.rep
      })
    }
    sigSeries[si] = sid
    series[sid].weight += sig.count
  }

  // Bound is per signature; fill per-pixel arrays and bound statistics.
  const sigBound = new Int32Array(sigs.length)
  let boundMax = 0, boundFailing = 0
  for (let si = 0; si < sigs.length; si++) {
    const b = boundOf(sigs[si])
    sigBound[si] = b
    if (b > boundMax) boundMax = b
    if (b > 6) boundFailing += sigs[si].count
  }

  // Exact per-series windows. Each candidate shift represents a whole interval
  // of window starts because only run-boundary crossings change the sequence.
  const seriesMax = new Int32Array(series.length)
  const failingDiff = new Int32Array(J + 1)
  let exactMax = -1, exactAtT = 0, exactAtP = 0
  const L = hz + 1

  for (let si = 0; si < series.length; si++) {
    const s = series[si]
    const starts = s.starts, lums = s.lums
    const R = starts.length
    if (R === 1) {
      seriesMax[si] = 0
      if (exactMax < 0) { exactMax = 0; exactAtT = 0; exactAtP = s.rep }
      continue
    }
    const lens = new Int32Array(R)
    for (let i = 0; i < R; i++) {
      const next = i + 1 < R ? starts[i + 1] : starts[0] + J
      lens[i] = next - starts[i]
    }
    const candSet = new Set()
    const shift = (L - 1) % J
    for (let i = 0; i < R; i++) {
      const st = starts[i]
      candSet.add(st)
      let c = st - shift
      if (c < 0) c += J
      candSet.add(c)
    }
    const cand = [...candSet].sort((a, b) => a - b)
    const M = cand.length
    const runAt = t => {
      let lo = 0, hi = R
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (starts[mid] <= t) lo = mid + 1
        else hi = mid
      }
      return lo ? lo - 1 : R - 1
    }
    let bestK = 0, bestT = 0
    for (let ci = 0; ci < M; ci++) {
      const t = cand[ci]
      let idx = runAt(t)
      let offset = t - starts[idx]
      if (offset < 0) offset += J
      let dist = lens[idx] - offset
      let remaining = L
      const seq = []
      // Fast path for the common short-window case.
      while (remaining > 0) {
        seq.push(lums[idx])
        if (dist >= remaining) break
        remaining -= dist
        idx = idx + 1 === R ? 0 : idx + 1
        dist = lens[idx]
      }
      const k = chainLength(seq)
      if (k > bestK) { bestK = k; bestT = t }
      const next = ci + 1 < M ? cand[ci + 1] : cand[0] + J
      const lenInt = next - t
      if (k > 6) {
        const w = s.weight
        let end = t + lenInt
        if (end <= J) {
          failingDiff[t] += w
          failingDiff[end] -= w
        } else {
          failingDiff[t] += w
          failingDiff[J] -= w
          failingDiff[0] += w
          failingDiff[end - J] -= w
        }
      }
    }
    seriesMax[si] = bestK
    if (bestK > exactMax) {
      exactMax = bestK
      exactAtT = bestT
      exactAtP = s.rep
    }
  }

  let curFail = 0, exactFailing = 0, exactFailingAt = 0
  for (let t = 0; t < J; t++) {
    curFail += failingDiff[t]
    if (curFail > exactFailing) {
      exactFailing = curFail
      exactFailingAt = t
    }
  }

  const result = {
    width, height, hz, period: J,
    exact: {
      transitions: exactMax,
      at: { t: exactAtT, x: exactAtP % width, y: Math.floor(exactAtP / width) },
      failing: exactFailing,
      failingAt: exactFailingAt
    },
    bound: { max: boundMax, failing: boundFailing }
  }

  if (perPixel) {
    const exact = new Int32Array(N)
    const bound = new Int32Array(N)
    for (let p = 0; p < N; p++) {
      const si = pixelSig[p]
      exact[p] = seriesMax[sigSeries[si]]
      bound[p] = sigBound[si]
    }
    result.perPixel = { exact, bound }
  }
  return result
}
