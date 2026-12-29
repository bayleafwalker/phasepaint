// Work on the validated, expanded Blood program. An edit changes a single
// authored owner at a pose. Every other layer and every untouched span survives.
export function waterDirection(program, report, identity) {
  function check(ok, message = 'Invalid water edit') {
    if (!ok) throw Error(message)
  }
  const int = (v, n) => Number.isSafeInteger(v) && v >= 0 && v < n
  const w = program.width,
    h = program.height
  const words = new Uint32Array(program.copyProgram().buffer)
  const tracks = program.schedule.map(([period, step, offset], i) => {
    const spans = report.passages?.[i]?.spans
    const name = (report.maps?.anchors ?? report.anchors)?.regions?.[i]?.name
    check(
      typeof name === 'string' &&
        name.length > 0 &&
        name.length <= 96 &&
        step === 1 &&
        offset === 0 &&
        Array.isArray(spans) &&
        spans.length > 0 &&
        spans.length <= 4096,
      'Use a braided edition with named anchor regions',
    )
    let length = 0
    const parts = spans.map(([start, end]) => {
      check(
        int(start, 0x100000000) && int(end, 0x100000000) && end > start,
        'Invalid passage',
      )
      const at = length
      length += end - start
      return { at, start, end }
    })
    check(length === period, 'Passage length differs from its clock')
    return { period, name, parts }
  })
  check(
    new Set(tracks.map((t) => t.name)).size === tracks.length,
    'Ambiguous current names',
  )
  const head = 8 + 3 * tracks.length
  check(!program.eventNames.length && words[0] === 0x3142464c)
  let pos = head
  const layers = program.layers.map(({ clock, poses }, i) => {
    check(
      clock === null || poses === tracks[clock].period,
      'Expected one pose per local sample',
    )
    const at = pos
    pos = words[at + 3 + poses]
    return { at, poses, clock, ink: program.palette[i + 1], id: i }
  })
  const colors = tracks.map((_, i) => layers.filter((l) => l.clock === i))
  const key = (x, y) => 1720 * y + x
  function hit(layer, t, k) {
    let a = words[layer.at + 3 + t],
      b = words[layer.at + 4 + t]
    while (a < b) {
      const m = a + 2 * Math.floor((b - a) / 4)
      if (k < words[m]) b = m
      else if (k >= words[m + 1]) a = m + 2
      else return true
    }
    return false
  }
  const cache = new Map()
  function inspect(x, y) {
    check(int(x, w) && int(y, h))
    const point = key(x, y)
    if (cache.has(point)) return cache.get(point)
    let clock = null,
      ground = words[7],
      track = null
    for (const l of layers) {
      if (l.clock === null) {
        if (hit(l, 0, point)) {
          if (track) return null
          ground = l.ink
        }
        continue
      }
      for (let t = 0; t < l.poses; t++)
        if (hit(l, t, point)) {
          if (clock === null) {
            clock = l.clock
            track = new Int16Array(l.poses).fill(-1)
          }
          if (clock !== l.clock || track[t] !== -1) return null
          track[t] = l.id
        }
    }
    if (!track) return null
    if (cache.size >= 256) cache.clear()
    const cell = { point, clock, ground, track }
    cache.set(point, cell)
    return cell
  }
  function mark(x, y, pose, op, ink = null) {
    const cell = inspect(x, y)
    check(cell, 'Select a pixel owned by one moving current')
    const { parts, name, period } = tracks[cell.clock]
    check(int(pose, period))
    const part = parts.findIndex(
      ({ at, start, end }) => pose < at + end - start,
    )
    const { at, start, end } = parts[part]
    return {
      x,
      y,
      name,
      part,
      start,
      end,
      offset: pose - at,
      pose,
      op,
      ink,
      source: identity,
    }
  }
  function resolve(s) {
    check(
      s &&
        int(s.pose, 4096) &&
        int(s.x, w) &&
        int(s.y, h) &&
        typeof s.name === 'string' &&
        s.name.length > 0 &&
        s.name.length <= 96 &&
        int(s.part, 4096) &&
        int(s.start, 0x100000000) &&
        int(s.end, 0x100000000) &&
        s.end > s.start &&
        s.end - s.start <= 4096 &&
        int(s.offset, s.end - s.start) &&
        typeof s.source === 'string' &&
        /^[a-f0-9]{64}$/.test(s.source) &&
        (s.op === 'paint'
          ? int(s.ink, 0x100000000) && s.ink >= 0xff000000
          : ['ground', 'swap'].includes(s.op) && s.ink === null),
    )
    const cell = inspect(s.x, s.y)
    if (!cell) return { issue: 'No single current here' }
    const track = tracks[cell.clock]
    if (track.name !== s.name)
      return { issue: 'Current changed to ' + track.name }
    const part = track.parts[s.part]
    if (!part) return { issue: 'Passage missing' }
    const { start, end, at } = part
    const pose =
      at +
      Math.floor(((2 * s.offset + 1) * (end - start)) / (2 * (s.end - s.start)))
    const nearest =
      s.op === 'paint'
        ? colors[cell.clock].reduce((best, l) => {
            const distance = (rgb) =>
              [0, 8, 16].reduce(
                (sum, b) =>
                  sum + (((rgb >>> b) & 255) - ((s.ink >>> b) & 255)) ** 2,
                0,
              )
            return distance(l.ink) < distance(best.ink) ? l : best
          })
        : null
    return {
      cell,
      pose,
      id: nearest?.id ?? -1,
      carried: s.source !== identity,
      shifted: s.start !== start || s.end !== end || s.pose !== pose,
      remixed: !!nearest && nearest.ink !== s.ink,
    }
  }
  function apply(strokes) {
    check(
      Array.isArray(strokes) && strokes.length <= 128,
      'Use at most 128 water edits',
    )
    const edits = new Map(),
      rows = []
    for (const stroke of strokes) {
      const row = resolve(stroke)
      rows.push(row)
      if (row.issue) continue
      const { cell, pose, id } = row
      if (!edits.has(cell.point))
        edits.set(cell.point, {
          cell,
          track: cell.track.slice(),
          owners: new Map(),
        })
      const { track, owners } = edits.get(cell.point)
      const next = (pose + 1) % track.length
      row.touches = []
      const set = (t, value) => {
        row.touches.push({ t, from: track[t], to: value })
        if (track[t] !== value) owners.set(t, row)
        track[t] = value
      }
      if (stroke.op === 'swap') {
        const old = track[pose]
        set(pose, track[next])
        set(next, old)
      } else set(pose, id)
    }
    const changes = new Map()
    let surviving = 0
    for (const { cell, track, owners } of edits.values())
      for (const [t, row] of owners) {
        const before = cell.track[t],
          after = track[t]
        if (before === after) continue
        surviving++
        ;(row.survives ??= []).push(t)
        for (const id of [before, after])
          if (id >= 0) {
            const address = layers[id].at + 3 + t
            if (!changes.has(address)) changes.set(address, [])
            changes.get(address).push([cell.point, id === after])
          }
      }
    return {
      rows,
      changes,
      surviving,
      unresolved: rows.filter((r) => r.issue).length,
    }
  }
  function compile({ changes }) {
    // At most one split or new interval per toggle, so two extra words suffice.
    const extra = [...changes.values()].reduce((s, v) => s + 2 * v.length, 0)
    const out = new Uint32Array(Math.min(8388608, words.length + extra))
    out.set(words.subarray(0, head))
    let dst = head
    for (const { at, poses } of layers) {
      const index = dst + 3
      out.set(words.subarray(at, at + 3), dst)
      dst += 4 + poses
      for (let t = 0; t < poses; t++) {
        const a = words[at + 3 + t],
          b = words[at + 4 + t],
          updates = changes.get(at + 3 + t)
        out[index + t] = dst
        if (!updates) {
          out.set(words.subarray(a, b), dst)
          dst += b - a
          continue
        }
        const emit = (x, y) => {
          if (x >= y) return
          if (dst > out[index + t] && out[dst - 1] === x && x % 1720 !== 0)
            out[dst - 1] = y
          else {
            check(dst + 2 <= out.length, 'Painting exceeds 32 MiB')
            out[dst++] = x
            out[dst++] = y
          }
        }
        updates.sort((a, b) => a[0] - b[0])
        let i = a,
          left = words[i]
        for (const [x, on] of updates) {
          while (i < b && words[i + 1] <= x) {
            emit(left, words[i + 1])
            i += 2
            left = words[i]
          }
          if (on) emit(x, x + 1)
          else {
            emit(left, x)
            left = x + 1
          }
        }
        while (i < b) {
          emit(left, words[i + 1])
          i += 2
          left = words[i]
        }
      }
      out[index + poses] = dst
    }
    check(dst <= out.length, 'Painting exceeds 32 MiB')
    return new Uint8Array(out.buffer, 0, dst * 4)
  }
  function archive(strokes) {
    return { format: 'water-edge-1', width: w, height: h, strokes }
  }
  function unpack(draft) {
    check(
      ['water-edge-1', 'water-edge-2'].includes(draft?.format) &&
        draft.width === w &&
        draft.height === h,
      'Use edge edits at the same resolution',
    )
    apply(draft.strokes)
    return draft.strokes.map(
      ({ x, y, name, part, start, end, offset, pose, op, ink, source }) => ({
        x,
        y,
        name,
        part,
        start,
        end,
        offset,
        pose,
        op,
        ink,
        source,
      }),
    )
  }
  return { inspect, tracks, colors, mark, apply, compile, archive, unpack }
}
