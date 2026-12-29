// Sparse, local matching of the unedited water. Mean luma favours the bank
// over individual spray. Temporal deviation disambiguates similar rocks.
export function waterCamera(program, editor, identity) {
  const { width: w, height: h } = program
  const side = 17,
    radius = 8,
    search = 20
  const fits = (x, y) =>
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    y >= 0 &&
    x < w &&
    y < h
  let field
  function map() {
    if (field) return field
    const sum = new Uint32Array(w * h),
      squares = new Uint32Array(w * h),
      n = 12
    for (let i = 0; i < n; ++i) {
      const frame = program.drawPhases(
        program.schedule.map(() => [2 * i + 1, 2 * n]),
      )
      for (let j = 0; j < w * h; j++) {
        const l = (frame[4 * j] + 2 * frame[4 * j + 1] + frame[4 * j + 2]) >> 2
        sum[j] += l
        squares[j] += l * l
      }
    }
    field = new Uint8Array(2 * w * h)
    for (let i = 0; i < w * h; i++) {
      const mean = sum[i] / n
      field[2 * i] = Math.round(mean)
      field[2 * i + 1] = Math.round(
        Math.sqrt(Math.max(0, squares[i] / n - mean * mean)),
      )
    }
    return field
  }
  function patch(x, y) {
    if (!fits(x, y)) throw Error('Camera anchor outside the painting')
    const data = new Uint8Array(2 * side * side),
      image = map()
    let k = 0
    for (let j = y - radius; j <= y + radius; j++)
      for (let i = x - radius; i <= x + radius; i++) {
        if (fits(i, j)) {
          const index = 2 * (j * w + i)
          data[k] = image[index]
          data[k + 1] = image[index + 1]
        }
        k += 2
      }
    return data
  }
  function save(strokes) {
    const base = editor.archive(strokes)
    const patches = strokes.map((s) => {
      const { x, y } = s.anchor ?? s
      return { x, y, data: btoa(String.fromCharCode(...patch(x, y))) }
    })
    return { ...base, format: 'water-edge-2', source: identity, patches }
  }
  function locate(a, src) {
    const image = map(),
      candidates = []
    let count = 0,
      total = 0,
      totalSq = 0
    const taps = []
    for (let j = -radius; j <= radius; j++)
      for (let i = -radius; i <= radius; i++) {
        if (!fits(a.x + i, a.y + j)) continue
        const k = 2 * ((j + radius) * side + i + radius)
        taps.push([i, j, src[k], src[k + 1]])
        total += src[k]
        totalSq += src[k] ** 2
        count++
      }
    // Boundary candidates must explain most of the original neighbourhood.
    const texture = Math.sqrt(
      Math.max(0, totalSq / count - (total / count) ** 2),
    )
    function score(x, y, step) {
      let sum = 0,
        used = 0
      for (let k = 0; k < taps.length; k += step) {
        const [i, j, mean, spread] = taps[k]
        if (!fits(x + i, y + j)) continue
        const at = 2 * ((y + j) * w + x + i)
        sum +=
          Math.abs(mean - image[at]) + 0.5 * Math.abs(spread - image[at + 1])
        used++
      }
      const coverage = used / Math.ceil(count / step)
      return coverage < 0.75 ? Infinity : sum / used + 5 * (1 - coverage)
    }
    for (let j = -search; j <= search; j++)
      for (let i = -search; i <= search; i++) {
        const x = a.x + i,
          y = a.y + j
        if (fits(x, y))
          candidates.push({
            x,
            y,
            error: score(x, y, 4),
            travel: i * i + j * j,
          })
      }
    const compare = (a, b) => a.error - b.error || a.travel - b.travel
    // Compare the runner-up at full resolution, including nearby pixels.
    const shortlist = candidates.sort(compare).slice(0, 20)
    for (const c of shortlist) c.error = score(c.x, c.y, 1)
    const [best, runner] = shortlist.sort(compare)
    const gap = (runner?.error ?? best.error) - best.error
    const reason =
      count < 81 || texture < 4
        ? 'Low detail'
        : !Number.isFinite(gap) || gap < Math.max(1, best.error * 0.18)
          ? 'Ambiguous match'
          : best.error > 12
            ? 'Source differs'
            : Math.max(Math.abs(best.x - a.x), Math.abs(best.y - a.y)) ===
                search
              ? 'Search boundary'
              : ''
    return { ...best, reason, gap }
  }
  function prepare(draft) {
    const strokes = editor.unpack(draft)
    const tracked = draft.format === 'water-edge-2'
    if (
      tracked &&
      (!Array.isArray(draft.patches) ||
        draft.patches.length !== strokes.length ||
        typeof draft.source !== 'string' ||
        !/^[a-f0-9]{64}$/.test(draft.source))
    )
      throw Error('Invalid camera record')
    const same = tracked
      ? draft.source === identity
      : strokes.every((s) => s.source === identity)
    const memo = new Map()
    const rows = strokes.map((s, i) => {
      const a = tracked ? draft.patches[i] : s
      if (!a || !fits(a.x, a.y)) throw Error('Invalid camera anchor')
      let src
      if (tracked) {
        if (typeof a.data !== 'string' || a.data.length !== 772)
          throw Error('Invalid camera patch')
        src = Uint8Array.from(atob(a.data), (v) => v.charCodeAt(0))
        if (src.length !== 2 * side * side) throw Error('Invalid camera patch')
      }
      const key = a.x + ',' + a.y + ':' + a.data
      if (!memo.has(key))
        memo.set(
          key,
          same || !tracked
            ? { x: a.x, y: a.y, reason: same ? '' : 'No camera reference' }
            : locate(a, src),
        )
      const best = memo.get(key)
      const x = best.x + s.x - a.x,
        y = best.y + s.y - a.y
      const valid = fits(x, y)
      const target = {
        ...s,
        x: valid ? x : s.x,
        y: valid ? y : s.y,
        anchor: { x: best.x, y: best.y },
      }
      return {
        original: s,
        target,
        anchor: { x: a.x, y: a.y },
        src,
        best,
        reason: valid ? best.reason : 'Offset outside painting',
        proposal: { ...target },
      }
    })
    // Give each distinct, confident camera reference one vote. Hand offsets
    // are attached to strokes, so never let them influence the camera.
    if (!same && tracked) {
      const votes = new Map()
      for (const { anchor: a, best: b, reason } of rows) {
        if (!reason)
          votes.set(a.x + ',' + a.y, { ...a, dx: b.x - a.x, dy: b.y - a.y })
      }
      for (const row of rows) {
        const { anchor: a, original: s, best: b } = row
        const local = [...votes.values()].filter(
          (v) => Math.hypot(v.x - a.x, v.y - a.y) <= 48,
        )
        if (local.length < 3) continue
        const agrees = (v) =>
          local.filter((u) => v.dx === u.dx && v.dy === u.dy).length
        const vote = local.find((v) => agrees(v) * 5 >= 4 * local.length)
        if (!vote || (b.x - a.x === vote.dx && b.y - a.y === vote.dy)) continue
        if (!row.reason) {
          row.reason = 'Local camera disagreement'
          continue
        }
        const { dx, dy } = vote
        if (!fits(s.x + dx, s.y + dy) || !fits(a.x + dx, a.y + dy)) continue
        row.support = agrees(vote)
        row.target = {
          ...s,
          x: s.x + dx,
          y: s.y + dy,
          anchor: { x: a.x + dx, y: a.y + dy },
        }
        row.proposal = { ...row.target }
      }
    }
    return { same, rows }
  }
  return { patch, save, prepare }
}
