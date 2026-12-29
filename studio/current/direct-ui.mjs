// Embedded only by direct.mjs. The immutable earlier program is the source.
const editor = waterDirection(previous, __PASSAGES__, identity)
const viewPoint = () => {
  const { index } = detail.snapshot()
  return { x: index % w, y: Math.floor(index / w) }
}
const hex = (ink) =>
  '#' +
  [0, 8, 16]
    .map((k) => ((ink >>> k) & 255).toString(16).padStart(2, '0'))
    .join('')
let strokes = [],
  history = [],
  future = [],
  batch = editor.apply([]),
  selected = null,
  labels = [],
  busy = false
const download = (file, name) => {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
const selectCell = (x, y) => {
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x >= w ||
    y >= h
  )
    throw Error('Pick a point inside the painting')
  if (x === w - 1 && y === h - 1)
    throw Error('Pick an edge with a neighbour to the right or below.')
  detail.restore({ index: y * w + x, step: x + 1 < w ? 1 : w })
  $('editX').value = x
  $('editY').value = y
  compare = true
}
const focus = (x, y, clock, t) => {
  play(false)
  selectCell(x, y)
  if (clock !== undefined) {
    solo = null
    frozen = null
    holds[clock] = t
  }
  show()
}
const act = (id, fn) => ($(id).onclick = () => run(fn))
async function run(fn) {
  if (busy) return
  busy = true
  $('tools').disabled = true
  play(false)
  warn('')
  try {
    await fn()
  } catch (error) {
    warn(error.message)
  } finally {
    busy = false
    $('tools').disabled = false
  }
}
function rebuildList() {
  const list = $('directList')
  list.replaceChildren()
  labels = batch.rows.map((row, i) => {
    const stroke = strokes[i],
      item = document.createElement('li'),
      status = document.createElement('output')
    const button = (title, fn) => {
      const b = document.createElement('button')
      b.textContent = title
      b.onclick = () => run(fn)
      item.append(b)
    }
    const title = [
      stroke.name,
      '(' + stroke.x + ', ' + stroke.y + ')',
      stroke.op === 'paint' ? hex(stroke.ink) : stroke.op,
    ]
    if (row.issue) title.push(row.issue)
    else {
      title.push(
        'pose ' + (row.shifted ? stroke.pose + 1 + ' → ' : '') + (row.pose + 1),
      )
      if (row.carried) title.push('carried')
      if (
        stroke.anchor &&
        (stroke.x !== stroke.anchor.x || stroke.y !== stroke.anchor.y)
      )
        title.push(
          'hand offset ' +
            (stroke.x - stroke.anchor.x) +
            ', ' +
            (stroke.y - stroke.anchor.y),
        )
      if (row.shifted) title.push('passage remapped')
      if (row.remixed)
        title.push('nearest ' + hex(previous.palette[row.id + 1]))
    }
    item.append(title.join(' · ') + ' · ', status)
    if (!row.issue)
      button('Visit', () => focus(stroke.x, stroke.y, row.cell.clock, row.pose))
    button('Move here', () => {
      const next = strokes.slice()
      next[i] = touch(stroke.op, stroke.ink)
      return install(next)
    })
    button('Remove', () => install(strokes.filter((_, k) => k !== i)))
    list.append(item)
    return status
  })
  $('editSummary').textContent =
    strokes.length +
    (strokes.length === 1 ? ' edit · ' : ' edits · ') +
    batch.surviving +
    (batch.surviving === 1
      ? ' changed pixel pose · '
      : ' changed pixel poses · ') +
    batch.unresolved +
    ' to rebind'
  $('exportInk').disabled = batch.unresolved > 0
  $('undo').disabled = !history.length
  $('redo').disabled = !future.length
}
async function install(next, direction = 'new') {
  const pending = editor.apply(next)
  const nextProgram = next.length
    ? await openProgram(life, editor.compile(pending))
    : previous
  if (direction === 'undo') {
    future.push(strokes)
    history.pop()
  } else {
    history.push(strokes)
    if (history.length > 128) history.shift()
    if (direction === 'redo') future.pop()
    else future = []
  }
  strokes = next
  batch = pending
  p = nextProgram
  rebuildList()
  show()
}
function touch(op, ink = null) {
  const { x, y } = viewPoint(),
    cell = editor.inspect(x, y)
  if (!cell) throw Error('Pick moving water with one owner.')
  return editor.mark(x, y, pose(cell.clock), op, ink)
}
feedback = (ratios, slot) => {
  const { x, y } = viewPoint(),
    cell = editor.inspect(x, y)
  const frame = new DataView(out.data.buffer)
  if (
    document.activeElement !== $('editX') &&
    document.activeElement !== $('editY')
  ) {
    $('editX').value = x
    $('editY').value = y
  }
  for (const id of [
    'applyInk',
    'ground',
    'swap',
    'forwardPose',
    'backPose',
    'brushInk',
  ])
    $(id).disabled = !cell
  if (cell) {
    const c = cell.clock,
      t = ratios[c][0]
    const { name, period, parts } = editor.tracks[c]
    const section = parts.findIndex(
      ({ at, start, end }) => t < at + end - start,
    )
    $('editTarget').textContent =
      name +
      ' · passage ' +
      (section + 1) +
      ' · pose ' +
      (t + 1) +
      ' of ' +
      period +
      ' · source sample ' +
      (parts[section].start + t - parts[section].at)
    const from = cell.track[t]
    const before =
      ink(from < 0 ? cell.ground : previous.palette[from + 1], slot) >>> 0
    const after = frame.getUint32(4 * (y * w + x), true)
    $('sourceChip').style.background = hex(before)
    $('editedChip').style.background = hex(after)
    $('colorsAtPoint').textContent = hex(before) + ' → ' + hex(after)
    if (selected !== c) {
      $('brushInk').replaceChildren()
      for (const { ink: color } of editor.colors[c])
        $('brushInk').append(new Option(hex(color), String(color)))
      selected = c
      $('brushInk').onchange()
    }
  } else
    $('editTarget').textContent =
      'No single moving current here. Pick another point.'
  $('chips').hidden = !cell
  for (const [i, row] of batch.rows.entries()) {
    if (row.issue) continue
    const t = ratios[row.cell.clock][0]
    const held = row.survives ?? []
    const visible = held.includes(t)
    let status = held.length + ' surviving'
    if (!held.length)
      status = row.touches.every((a) => a.from === a.to)
        ? 'Same ink'
        : 'Replaced or cancelled'
    else if (!visible) status += ' · other pose'
    else {
      const k = 4 * (strokes[i].y * w + strokes[i].x)
      const color = (id) =>
        ink(id < 0 ? row.cell.ground : previous.palette[id + 1], slot) >>> 0
      const value = frame.getUint32(k, true)
      status +=
        value === color(row.cell.track[t])
          ? ' · same in this light'
          : ' · visible'
    }
    if (labels[i].textContent !== status) labels[i].textContent = status
  }
}
$('brushInk').onchange = () => {
  $('brushChip').style.background = hex(Number($('brushInk').value))
}
act('goSample', () => {
  const sample = $('edgeSample').valueAsNumber
  if (
    !Number.isSafeInteger(sample) ||
    sample < 0 ||
    sample > Math.floor((max * hz) / 1000)
  )
    throw Error('Choose a whole sample within the playback range.')
  seek(Math.ceil((sample * 1000) / hz))
})
$('editX').max = w - 1
$('editY').max = h - 1
$('pickCell').onclick = () => {
  const x = $('editX').valueAsNumber,
    y = $('editY').valueAsNumber
  run(() => focus(x, y))
}
for (const [id, delta] of [
  ['forwardPose', 1],
  ['backPose', -1],
]) {
  act(id, () => {
    const { x, y } = viewPoint(),
      { clock } = editor.inspect(x, y),
      n = editor.tracks[clock].period
    focus(x, y, clock, (pose(clock) + delta + n) % n)
  })
}
act('applyInk', () =>
  install([...strokes, touch('paint', Number($('brushInk').value))]),
)
act('ground', () => install([...strokes, touch('ground')]))
act('swap', () => install([...strokes, touch('swap')]))
act('undo', () => install(history.at(-1), 'undo'))
act('redo', () => install(future.at(-1), 'redo'))
act('saveStrokes', () =>
  download(
    new Blob([JSON.stringify(camera.save(strokes))], {
      type: 'application/json',
    }),
    'water-edits.json',
  ),
)
$('loadStrokes').onclick = () => $('strokes').click()
$('strokes').onchange = () => {
  const file = $('strokes').files[0]
  $('strokes').value = ''
  if (file)
    run(async () => {
      if (file.size > 262144) throw Error('Edit file too large')
      await stage(JSON.parse(await file.text()))
    })
}
act('exportInk', async () => {
  if (batch.unresolved)
    throw Error('Repair the unresolved edits before exporting')
  const gzip = new Blob([p.copyProgram()])
    .stream()
    .pipeThrough(new CompressionStream('gzip'))
  download(await new Response(gzip).blob(), 'demo.qfp.gz')
})
$('left-label').textContent = 'Source'
$('guide').textContent =
  'The source remains on the left. Mark changes highlights the edited pixels visible at this pose.'
split = 0
rebuildList()
