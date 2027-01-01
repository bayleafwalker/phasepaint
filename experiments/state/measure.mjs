import {gzipSync} from 'node:zlib'
import {mix, linearAt, blockStep, ladderAt, arrivals, growthAt, blockView} from './state.mjs'

const W = 96, H = 48, N = W * H, grid = {width: W, height: H}
const FRAME_BYTES = Math.ceil(N / 8)
const round = (x, places = 4) => Math.round(x * 10 ** places) / 10 ** places
const median = xs => {
  const a = [...xs].sort((x, y) => x - y)
  const m = a.length >> 1
  return a.length & 1 ? a[m] : (a[m - 1] + a[m]) / 2
}
const gzip9 = buf => gzipSync(buf, {level: 9}).length

function packBits(state) {
  const out = Buffer.allocUnsafe(FRAME_BYTES)
  out.fill(0)
  for (let i = 0; i < N; i++) if (state[i] & 1) out[i >> 3] |= 1 << (i & 7)
  return out
}

const runs = new Uint32Array(2 * N)
function scanState(state) {
  let count = 0, live = 0
  for (let y = 0; y < H; y++) {
    const row = y * W
    let x = 0
    while (x < W) {
      if (!state[row + x]) { x++; continue }
      const left = x
      live++
      while (++x < W && state[row + x]) live++
      runs[2 * count] = row + left
      runs[2 * count + 1] = row + x
      count++
    }
  }
  return {count, live}
}

function frameBuffer(count) {
  const b = Buffer.allocUnsafe(count * 8)
  for (let k = 0; k < count; k++) {
    b.writeUInt32LE(runs[2 * k], k * 8)
    b.writeUInt32LE(runs[2 * k + 1], k * 8 + 4)
  }
  return b
}

// (a) Linear field.
const kernel = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]
const linearStart = Uint8Array.from({length: N}, (_, i) => +(mix(1, i) % 8 === 0))
const linearSeeks = []
for (let i = 0; i < 200; i++) {
  const lo = mix(0x13579bdf, i), hi = mix(0x2468ace0, i)
  const T = (BigInt(hi) << 32n) | BigInt(lo)
  const before = performance.now()
  linearAt(linearStart, grid, kernel, T)
  linearSeeks.push(performance.now() - before)
}
const linear = {
  initial_bits_bytes: FRAME_BYTES,
  kernel_bytes: kernel.length * 2,
  total_bytes: FRAME_BYTES + kernel.length * 2,
  seeks: 200,
  median_ms: round(median(linearSeeks), 4),
  worst_ms: round(Math.max(...linearSeeks), 4)
}

// One pass supplies the block ladder rungs for all horizons and K values,
// plus the 3600-step block baseline and its density samples.
const blockStart = Uint8Array.from({length: N}, (_, i) => +(mix(1, i) % 8 === 0))
const MAX_T = Math.ceil(1_000_000 / 1024) * 1024
const blockDensityTimes = new Set([0, 1, 10, 100, 1000, 1800, 3599, 3600, 10000, 100000, 1000000])
const blockDensity = {}
const snapshots = []
const packedSnapshots = []
const blockChunks = []
let blockRuns = 0
let cur = blockStart.slice()
for (let t = 0; t <= MAX_T; t++) {
  if (t % 64 === 0) {
    snapshots.push(cur.slice())
    packedSnapshots.push(packBits(cur))
  }
  if (t < 3600 || blockDensityTimes.has(t)) {
    const s = scanState(blockView(cur, t))
    if (blockDensityTimes.has(t)) blockDensity[t] = round(s.live / N, 6)
    if (t < 3600) {
      const buf = frameBuffer(s.count)
      blockChunks.push(buf)
      blockRuns += s.count
    }
  }
  if (t < MAX_T) cur = blockStep(cur, grid, BigInt(t))
}
const blockRaw = Buffer.concat(blockChunks)
blockChunks.length = 0
const blockBaseline = {
  steps: 3600,
  runs: blockRuns,
  raw_bytes: blockRaw.length,
  gzip9_bytes: gzip9(blockRaw),
  density: blockDensity
}

// (b) Block ladder from the snapshots above.  The last rung is the next
// multiple at or after the horizon, keeping seeks within K/2 steps.
const ladderResults = []
for (const horizon of [3600, 86400, 1000000]) {
  for (const K of [64, 256, 1024]) {
    const last = Math.ceil(horizon / K)
    const count = last + 1
    const rungs = new Array(count)
    const packed = Buffer.allocUnsafe(count * FRAME_BYTES)
    for (let k = 0; k < count; k++) {
      const snap = (k * K) / 64
      rungs[k] = snapshots[snap]
      packedSnapshots[snap].copy(packed, k * FRAME_BYTES)
    }
    const ladder = {grid: {width: W, height: H}, every: K, length: horizon + 1, rungs}
    const positions = []
    const seed = mix(horizon & 0xffffffff, K)
    for (let i = 0; i < 200; i++)
      positions.push(Math.min(horizon, Math.floor((mix(seed, i) / 0x100000000) * (horizon + 1))))
    positions.push(K / 2) // exact worst-case distance from a rung
    let worstSteps = 0, worstMs = 0
    const seekTimes = []
    for (const at of positions) {
      const before = performance.now()
      const r = ladderAt(ladder, at)
      const dt = performance.now() - before
      if (r.steps > worstSteps) worstSteps = r.steps
      if (dt > worstMs) worstMs = dt
      seekTimes.push(dt)
    }
    ladderResults.push({
      horizon,
      K,
      rungs: count,
      rung_bytes: packed.length,
      gzip9_bytes: gzip9(packed),
      worst_seek_steps: worstSteps,
      worst_seek_ms: round(worstMs, 4),
      median_seek_ms: round(median(seekTimes), 4)
    })
  }
}

// (c) Renewed growth.
const growthOpts = {width: W, height: H, seed: 7, epochLength: 3600, density: 4}
const buildTimes = []
for (let e = 0; e < 5; e++) {
  const before = performance.now()
  arrivals(growthOpts, BigInt(e))
  buildTimes.push(performance.now() - before)
}
growthAt(growthOpts, 0n) // populate the cached arrival map for epoch 0
const frameTimes = []
for (let i = 0; i < 500; i++) {
  const n = Math.floor((mix(0x4242, i) / 0x100000000) * 3600)
  const before = performance.now()
  growthAt(growthOpts, BigInt(n))
  frameTimes.push(performance.now() - before)
}
const growth = {
  parameters_bytes: 12,
  parameter_fields: {width: 2, height: 2, seed: 4, epochLength: 2, density: 2},
  arrival_build_ms: round(median(buildTimes), 4),
  cached_frame_ms: round(median(frameTimes), 6),
  cached_frame_mean_ms: round(frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length, 6)
}

// (d) Baked baselines for growth over epoch 0, and its density samples.
const growthDensityTimes = new Set([0, 1, 10, 100, 1000, 1800, 3599])
const growthDensity = {}
const growthChunks = []
let growthRuns = 0
const arrival = arrivals(growthOpts, 0n)
for (let t = 0; t < 3600; t++) {
  let count = 0, live = 0
  for (let y = 0; y < H; y++) {
    const row = y * W
    let x = 0
    while (x < W) {
      if (arrival[row + x] > t) { x++; continue }
      const left = x
      live++
      while (++x < W && arrival[row + x] <= t) live++
      runs[2 * count] = row + left
      runs[2 * count + 1] = row + x
      count++
    }
  }
  if (growthDensityTimes.has(t)) growthDensity[t] = round(live / N, 6)
  const buf = frameBuffer(count)
  growthChunks.push(buf)
  growthRuns += count
}
const growthRaw = Buffer.concat(growthChunks)
growthChunks.length = 0
const growthBaseline = {
  steps: 3600,
  runs: growthRuns,
  raw_bytes: growthRaw.length,
  gzip9_bytes: gzip9(growthRaw),
  density: growthDensity
}

console.log(JSON.stringify({grid: {width: W, height: H}, linear, block_ladder: ladderResults, growth, baselines: {block: blockBaseline, growth: growthBaseline}}, null, 2))
