import { gradient } from './gradient.mjs'
import { openProgram } from './program.mjs'

const $ = (id) => document.getElementById(id)
const canvas = $('art'),
  ctx = canvas.getContext('2d'),
  lens = $('crop').getContext('2d')
const help = {
  depth: 'Nearer pixels have larger values. Try 200 for stone and 0 for an opening.',
  cloud: 'Sky tint applies below depth 64 in cloudy, rainy and snowy builds.',
  rain: 'Set to zero for shelter from all three rain bands.',
  snow: 'Falling snow stays in world coordinates. Set to zero under cover.',
  settle: 'Static snow on the base. Regenerate after correcting depth to find new ledges.',
  shore: 'Local waterline. 128 follows Waterline, 127 raises it one row, 129 lowers it. Use Tilt water for a slope. Pool and lock still mask the reflection.',
  pool: 'Set Waterline to the first reflected row to enable shelter and reflections. Paint black to mask out the bank. Rain and snow sample the cutout before reflection.',
  cap: 'Attached snow follows the moving cutout. Paint within its silhouette.',
  motion: 'Glint coverage. Set to zero to hold a region still.',
  phase: 'Starting position along a twelve-pose glint cycle. Ramp across a current.',
  wind: '128 is still. Higher values move rain and snow right and increase cloud sway.',
  lock: '255 pins the base through every effect. Zero unlocks. Avoid the moving cutout.',
  normal: 'Horizontal surface normal. 128 faces forward. Larger values strengthen shadow response.',
  light: 'Local light response. Zero keeps windows clear of moving ground shadows.',
  shadow: 'Cloud shadow coverage on any depth. Light and normal modulate the result.',
}
let candidate, proposalName, surface
let knots = [], ramp = null
function shiftAtTick(){
  if(!front)return 0
  const period=state.config.periods.sway
  const pose=Math.floor((Number($('tick').value)%period)*12/period)
  return state.config.sway[pose]
}
function attachedIndex(i,dx){
  const u=i%w-dx
  return u>=0&&u<w&&front?.[(i-dx)*4+3]?i-dx:-1
}
function posedCap(){
  return key()==='cap'&&$('tool').value==='stamp'&&['overlay','solo','edits','preview'].includes($('view').value)
}
function sampleSurface() {
  if (busy || stroke) return
  stop()
  const i = y*w+x
  // Preview and the stamp overlay show the posed cutout. The ordinary
  // cap brush, gradient and correction views use the original silhouette.
  const shift=$('view').value==='preview'||posedCap()?shiftAtTick():0
  const local=key()==='cap'||$('view').value==='preview'?attachedIndex(i,shift):-1
  if(key()==='cap'&&local<0){
    surface=null
    $('channels').replaceChildren()
    $('sampleInfo').textContent='No sample'
    return message('Point inside the cutout to sample attached snow.',true)
  }
  surface = Object.fromEntries(Object.keys(help)
    .filter(k => maps[k] && k !== 'lock' && k !== 'cap')
    .map(k => [k, maps[k][i]]))
  if(local>=0)surface.cap=maps.cap[local]
  $('sampleInfo').textContent = 'Source at '+x+', '+y+' · base maps'+
    (local>=0?' · cap at local '+(local%w)+', '+y:'')
  const previous = new Set(channels())
  const first = !$('channels').children.length || (previous.size===1&&previous.has('cap')&&local<0)
  $('channels').replaceChildren(...Object.entries(surface).map(([k,v]) => {
    const label = document.createElement('label')
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.value = k
    box.checked = key()==='cap' ? k==='cap' : first ? ['depth','rain','snow','motion','phase','pool'].includes(k) : previous.has(k)
    label.append(box, k+' '+v)
    return label
  }))
  $('surface').open = true
  $('tool').value = 'stamp'
  anchor = null
  render()
}
const channels = () => [...$('channels').querySelectorAll('input:checked')].map(b=>b.value)
$('sample').onclick = sampleSurface
let state, maps, edits, w, h, original, base, front, frame, selected, anchor, stroke
let x = 0,
  y = 0,
  busy = false,
  dirty = false,
  program,
  timer
const past = [],
  future = []
const key = () => $('map').value
const clamp = (v, max, min = 0) => Math.min(max, Math.max(min, Math.round(v) || 0))
const decode = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const encode = (a) => {
  let text = ''
  // Keep each call within the argument limit. Multiples of three add no padding.
  for (let i = 0; i < a.length; i += 24576)
    text += btoa(String.fromCharCode(...a.subarray(i, i + 24576)))
  return text
}
const convert = (obj, fn) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fn(v)]))
const payload = () => ({ ...state, maps: convert(maps, encode), edits: convert(edits, encode) })

function message(text, error = false) {
  $('status').textContent = text
  $('status').classList.toggle('error', error)
}
async function request(path, data = '') {
  const res = await fetch('/' + path, {
    method: 'POST',
    body: data instanceof Blob ? data : JSON.stringify(data),
  })
  if (!res.ok) throw Error(await res.text())
  return res
}
async function run(action) {
  if (busy || stroke) return
  const focus = document.activeElement
  busy = true
  document.querySelector('main').inert = true
  document.querySelector('header').inert = true
  stop()
  try {
    await action()
  } catch (e) {
    message(e.message || 'Unable to read this project.', true)
  } finally {
    busy = false
    document.querySelector('main').inert = document.querySelector('header').inert = false
    focus?.focus({ preventScroll: true })
  }
}
function download(blob, name) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
function load(data) {
  candidate = null
  state = data
  ;[w, h] = data.config.size
  maps = convert(data.maps, decode)
  edits = convert(data.edits, decode)
  original = decode(data.source)
  base = decode(data.base)
  front = data.front && decode(data.front)
  if (front && !maps.pool) {
    maps.pool = new Uint8Array(w*h).fill(255)
    edits.pool = new Uint8Array(w*h)
    state.config.mirror = 0
  }
  if (front && !maps.shore) {
    maps.shore = new Uint8Array(w*h).fill(128)
    edits.shore = new Uint8Array(w*h)
    state.config.shore = true
  }
  canvas.width = w
  canvas.height = h
  frame = ctx.createImageData(w, h)
  x = w >> 1
  y = h >> 1
  surface = null
  knots = []
  ramp = null
  $('rampStart').value = $('turns').value = 0
  $('rampEnd').value = 255
  $('glint').checked = false
  $('roundPath').checked = true
  $('channels').replaceChildren()
  $('sampleInfo').textContent = 'No sample'
  selected = anchor = stroke = program = null
  past.length = future.length = 0
  dirty = false
  $('tick').value = $('scrub').value = 0
  $('play').disabled = true
  $('map').replaceChildren(
    ...Object.keys(help)
      .filter((k) => maps[k])
      .map((k) => new Option(k, k)),
  )
  $('view').value = 'base'
  $('tool').value = 'inspect'
  $('horizon').max = h - 1
  $('value').value = $('slider').value = 255
  const { frames, seam, source } = data.recipe
  $('sourceInfo').textContent =
    w +
    ' × ' +
    h +
    ' · source ' +
    source.slice(0, 12) +
    (frames.length
      ? ' · ' +
        frames.length +
        ' frames · ' +
        data.recipe.turn +
        ' per exact turn · seam mean luma difference ' +
        seam.toFixed(2)
      : '')
  sync()
  selection(null)
  message('Inspect a pixel or select Paint to start correcting depth.')
}
function sync() {
  $('undo').disabled = !past.length
  $('redo').disabled = !future.length
  $('capHint').hidden = !front
  $('mirrorRow').hidden = !front
  $('shoreRow').hidden = !front
  $('slope').disabled = !state.config.mirror
  $('mirror').max = h - 1
  $('mirror').value = state.config.mirror ?? 0
  $('weather').value = state.weather
  $('seed').value = state.config.seed
  $('horizon').value = state.horizon
  $('inks').replaceChildren()
  for (const name of new Set([
    ...Object.keys(state.config.inks),
    ...Object.keys(state.config.periods),
  ])) {
    if (name === 'sway' && !front) continue
    const row = document.createElement('label')
    row.textContent = name
    for (const field of ['inks', 'periods']) {
      if (!(name in state.config[field])) continue
      const input = document.createElement('input')
      input.type = field === 'inks' ? 'color' : 'number'
      input.min = 12
      input.max = 4294967295
      input.setAttribute('aria-label', name + (field === 'inks' ? ' ink' : ' period'))
      input.value = state.config[field][name]
      input.onchange = () => {
        if (!input.checkValidity() || !input.value) return sync()
        record()
        state.config[field][name] = field === 'inks' ? input.value : Number(input.value)
        changed()
      }
      row.append(input)
    }
    $('inks').append(row)
  }
  render()
}
function snapshot() {
  return {
    maps: { ...maps },
    edits: { ...edits },
    config: structuredClone(state.config),
    horizon: state.horizon,
    weather: state.weather,
    map: key(),
  }
}
function record(k) {
  past.push(snapshot())
  if (past.length > 16) past.shift()
  future.length = 0
  for (const name of Array.isArray(k) ? k : k ? [k] : []) {
    maps[name] = maps[name].slice()
    edits[name] = edits[name].slice()
  }
}
function changed() {
  dirty = true
  stop()
  program = null
  $('play').disabled = true
  if ($('view').value === 'preview') $('view').value = 'overlay'
  message('Edited · Build preview to review this version.')
  sync()
}
function restore(from, to) {
  if (!from.length || stroke || busy) return
  to.push(snapshot())
  const s = from.pop()
  maps = s.maps
  edits = s.edits
  $('map').value = s.map
  Object.assign(state, { config: s.config, horizon: s.horizon, weather: s.weather })
  changed()
}
$('undo').onclick = () => restore(past, future)
$('redo').onclick = () => restore(future, past)
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && e.target.tagName !== 'INPUT') {
    e.preventDefault()
    if (e.shiftKey) $('redo').click()
    else $('undo').click()
  }
})
for (const id of ['weather', 'horizon', 'seed', 'mirror'])
  $(id).onchange = () => {
    if (!$(id).value || !$(id).checkValidity()) return sync()
    record()
    if (id === 'seed' || id === 'mirror') state.config[id] = Number($(id).value)
    else state[id] = id === 'weather' ? $(id).value : Number($(id).value)
    changed()
  }

$('slope').onclick = () => {
  if (!front || !state.config.mirror || busy || stroke) return
  const [a,b] = ['leftRise','rightRise'].map(id=>$(id).valueAsNumber)
  if (![a,b].every(v=>Number.isInteger(v)&&v>=-128&&v<=127))
    return message('Choose two whole offsets from −128 to 127.',true)
  let left=w,right=-1
  for(let i=0;i<w*h;i++)if(!selected||selected[i]){
    left=Math.min(left,i%w)
    right=Math.max(right,i%w)
  }
  if(right<left)return
  record('shore')
  $('map').value='shore'
  for(let i=0;i<w*h;i++)if(!maps.lock[i]&&(!selected||selected[i])){
    const t=(i%w-left)/Math.max(1,right-left)
    maps.shore[i]=128+Math.round(a+(b-a)*t)
    edits.shore[i]=1
  }
  changed()
}

function previewGradient() {
  const active = $('tool').value === 'gradient'
  $('ramp').hidden = !active
  ramp = null
  if (!active) return
  const k = key(), phase = k === 'phase'
  $('rampPhase').hidden = !phase
  $('backPoint').disabled = $('clearPath').disabled = !knots.length
  $('sampleEnds').disabled = knots.length < 2
  $('applyPath').disabled = true
  const stats = $('rampStats')
  if (k === 'lock') {
    stats.textContent = 'Choose a map other than lock.'
    return
  }
  if (knots.length < 2) {
    stats.textContent = knots.length ? 'Add another point.' : 'Set the first point on the painting.'
    return
  }
  try {
    ramp = gradient({ width:w, height:h, knots, key:k, maps, edits, selection:selected, front,
      radius:$('radius').valueAsNumber, rounded:$('roundPath').checked,
      start:$('rampStart').valueAsNumber, end:$('rampEnd').valueAsNumber,
      turns:phase ? $('turns').valueAsNumber : 0, glint:phase && $('glint').checked })
    stats.textContent = knots.length+' points · '+ramp.length.toFixed(1)+' px · '+
      ramp.count+' values ready · '+ramp.protectedCount+' protected'
    $('applyPath').disabled = !ramp.count
  } catch (e) {
    stats.textContent = e.message
  }
}

function reviewGradient() {
  stop()
  if (!['overlay','solo'].includes($('view').value)) $('view').value = 'overlay'
  render()
}

function addPoint() {
  if (knots.length >= 64) return message('Remove a point before adding more. Limit 64.',true)
  if (knots.at(-1)?.[0] !== x || knots.at(-1)?.[1] !== y) knots.push([x,y])
  reviewGradient()
}

for (const id of ['rampStart','rampEnd','turns','roundPath','glint','radius'])
  $(id).oninput = () => {
    if ($('tool').value === 'gradient') reviewGradient()
  }
$('backPoint').onclick = () => { knots.pop(); reviewGradient() }
$('clearPath').onclick = () => { knots = []; reviewGradient() }
$('sampleEnds').onclick = () => {
  for (const [id,[a,b]] of [['rampStart',knots[0]],['rampEnd',knots.at(-1)]])
    $(id).value = maps[key()][b*w+a]
  reviewGradient()
}
$('applyPath').onclick = () => {
  if (busy || stroke || $('tool').value !== 'gradient') return
  previewGradient()
  if (!ramp?.count) return
  const count = ramp.count
  record()
  Object.assign(maps, ramp.maps)
  Object.assign(edits, ramp.edits)
  $('tool').value = 'inspect'
  $('view').value = 'overlay'
  changed()
  message(count+' path values corrected · Undo restores all maps. Choose Path gradient to reuse the line.')
}

function contrast(i, j) {
  for (let c = 0; c < 3; c++) if (Math.abs(original[i * 3 + c] - original[j * 3 + c]) > 100) return true
  return false
}
function boundary(a, i) {
  return (i % w && a[i - 1] !== a[i]) || (i >= w && a[i - w] !== a[i])
}
function render() {
  const view = $('view').value
  if (view !== 'preview') previewGradient()
  else if ($('tool').value !== 'gradient') $('ramp').hidden = true
  const k = key(),
    mask = ramp && ['overlay','solo'].includes(view) ? ramp.maps[k] : maps[k],
    marks = edits[k]
  const src = view === 'source' ? original : base
  const comparing = view === 'difference' && candidate
  let pending = 0, protectedCount = 0, crossings = 0
  $('compare').disabled = $('discard').disabled = !candidate
  $('view').querySelector('[value="difference"]').disabled = !candidate
  const dst = frame.data
  const compiled = view === 'preview' && program
  const shifted=posedCap(),offset=shifted?shiftAtTick():0
  if (compiled) dst.set(program.draw(Number($('tick').value)))
  else
    for (let i = 0, p = 0; i < w * h; i++, p += 4) {
      const source=shifted?attachedIndex(i,offset):i
      const cut = front && source>=0 && front[4*source+3] && view !== 'source' && view !== 'base' && k === 'cap'
      const rgb = cut ? front : src,
        j = cut ? 4*source : i * 3
      let r = rgb[j],
        g = rgb[j + 1],
        b = rgb[j + 2]
      if (view === 'solo') r = g = b = source<0?0:mask[source]
      if (view === 'overlay' || view === 'edits') {
        const a = source<0?0:0.72 * (view === 'edits' ? marks[source] : mask[source] / 255)
        r += (255 - r) * a
        g += (94 - g) * a
        b += (154 - b) * a
      }
      if (comparing) {
        const d = maps.depth[i], z = candidate[i]
        r = g = b = d * .55
        if (d !== z) {
          const crossing = crosses(d, z)
          const held = edits.depth[i] || maps.lock[i]
          if (!selected || selected[i]) {
            if (held) protectedCount++
            else if (crossing || $('scope').value === 'all') {
              pending++
              if (crossing) crossings++
            }
          }
          if (held) {r = 172; g = 110; b = 231}
          else if (crossing || $('scope').value === 'all') {
            r = z > d ? 255 : 70
            g = z > d ? 172 : 204
            b = z > d ? 61 : 237
          }
        }
      }
      if (view === 'edges') {
        const d = maps.depth
        const delta = Math.max(
          i % w ? Math.abs(d[i] - d[i - 1]) : 0,
          i >= w ? Math.abs(d[i] - d[i - w]) : 0,
        )
        if (delta > 32 || boundary(maps.lock, i)) {
          r = 255
          g = 193
          b = 58
        } else {
          const jump = Math.max(
            i % w ? Math.abs(mask[i] - mask[i - 1]) : 0,
            i >= w ? Math.abs(mask[i] - mask[i - w]) : 0,
          )
          if (jump > 48) {
            r = 99
            g = 234
            b = 217
          } else if (
            !edits.depth[i] &&
            ((i % w && contrast(i, i - 1)) || (i >= w && contrast(i, i - w)))
          ) {
            r = 205
            g = 137
            b = 255
          }
        }
      }
      dst[p] = r
      dst[p + 1] = g
      dst[p + 2] = b
      dst[p + 3] = 255
      if (selected && view !== 'preview' && view !== 'source' && view !== 'base') {
        if (!selected[i]) {
          dst[p] *= 0.45
          dst[p + 1] *= 0.45
          dst[p + 2] *= 0.45
        }
        if (boundary(selected, i)) {
          dst[p] = 255
          dst[p + 1] = 255
          dst[p + 2] = 255
        }
      }
    }
  inspect()
  $('adopt').disabled = !pending
  $('comparison').textContent = comparing
    ? proposalName+' · '+pending+' changes · '+crossings+' occlusions · '+protectedCount+' protected'
    : candidate ? 'Review to see the proposal on this selection.' : 'Choose a proposal. Corrections and locks stay protected.'
  $('help').textContent = help[k]
  $('legend').textContent = {
    overlay: 'Pink shows higher values. The selection stays bright.',
    edits: 'Pink marks corrections held through regeneration.',
    difference: 'Gold moves nearer, blue farther. Violet marks protected pixels. Occlusions cross sky or particle depth thresholds.',
    edges:
      'Gold marks depth jumps or locks, mint other strong mask edges. Violet flags contrast without a depth jump for review.',
    preview: 'Delivered pixels at 12 samples per second. Detail follows the pointer.',
    source: 'Original source before palette reduction.',
    base: 'Reduced plate before weather and cutouts.',
    solo: 'Black is 0. White is 255.',
  }[view]
}
function inspect() {
  const i = y * w + x,
    k = key(),
    d = maps.depth[i]
  const pos=posedCap()||($('view').value==='preview'&&k==='cap')?attachedIndex(i,shiftAtTick()):i
  $('pixel').textContent = x+', '+y+' · '+k+' '+(pos<0?'outside cutout':
    maps[k][pos]+(edits[k][pos]?' · corrected':' · generated'))
  if (ramp && ramp.maps[k] && ['overlay','solo'].includes($('view').value) &&
      !edits[k][i] && ramp.edits[k][i]) $('pixel').textContent += ' → '+ramp.maps[k][i]+' preview'
  const local = x - shiftAtTick()
  const owner = front && local >= 0 && local < w && front[(y * w + local) * 4 + 3]
  $('effects').textContent =
    (owner ? 'Cutout at local x ' + local : 'Base') +
    ' · depth ' +
    d +
    ($('view').value === 'difference' && candidate ? ' → '+candidate[i] : '') +
    (maps.lock[i]
      ? ' · locked'
      : ' · ' +
        [96, 188, 248].filter((z) => z > d).length +
        ' possible bands · rain ' +
        maps.rain[i] +
        ' · snow ' +
        maps.snow[i] +
        ' · glint ' +
        maps.motion[i] +
        ' at pose ' +
        Math.floor((maps.phase[i] * 12) / 256))
  if (state.config.mirror && (k==='shore'||k==='pool')) {
    const line=state.config.mirror+maps.shore[i]-128
    const row=2*line-1-y
    $('effects').textContent+=' · waterline '+line+
      (y>=line&&row>=0&&maps.pool[i]&&!maps.lock[i]?' · source row '+row:' · outside reflection')
  }
  ctx.putImageData(frame, 0, 0)
  lens.imageSmoothingEnabled = false
  lens.fillStyle = '#101526'
  lens.fillRect(0, 0, 216, 152)
  lens.drawImage(canvas, x - 13, y - 9, 27, 19, 0, 0, 216, 152)
  lens.strokeStyle = '#ffcd68'
  lens.strokeRect(103.5, 71.5, 9, 9)
  if ($('view').value !== 'preview') {
    ctx.strokeStyle = '#ffcd68'
    ctx.lineWidth = Math.max(1, w / canvas.clientWidth)
    if ($('tool').value === 'gradient' && knots.length) {
      ctx.save()
      ctx.strokeStyle = '#ffcd68'
      ctx.fillStyle = '#ffcd68'
      ctx.beginPath()
      for (const [a,b] of ramp?.points ?? knots) ctx.lineTo(a+.5,b+.5)
      ctx.stroke()
      const side = Math.max(1,Math.round(5*w/canvas.clientWidth))
      for (const [a,b] of knots) ctx.fillRect(a+.5-side/2,b+.5-side/2,side,side)
      ctx.restore()
    }
    if (anchor) ctx.strokeRect(anchor.x, anchor.y, x - anchor.x, y - anchor.y)
    else {
      ctx.beginPath()
      ctx.arc(x + 0.5, y + 0.5, Math.max(1, clamp($('radius').value, 80) + 0.5), 0, 2 * Math.PI)
      ctx.stroke()
    }
  }
}

function selection(mask) {
  selected = mask
  anchor = null
  $('count').textContent = mask ? mask.reduce((a, b) => a + b, 0) + ' px' : 'Whole map'
  $('fill').disabled = !mask
  if (mask) {
    stop()
    $('view').value = 'overlay'
  }
  render()
}
function connected() {
  const mask = new Uint8Array(w * h),
    queue = new Int32Array(w * h)
  const seed = y * w + x,
    tolerance = clamp($('tol').value, 255)
  let count = 0
  function visit(i) {
    if (mask[i]) return
    for (let c = 0; c < 3; c++)
      if (Math.abs(original[3 * i + c] - original[3 * seed + c]) > tolerance) return
    mask[i] = 1
    queue[count++] = i
  }
  visit(seed)
  for (let n = 0; n < count; n++) {
    const i = queue[n]
    if (i % w) visit(i - 1)
    if (i % w < w - 1) visit(i + 1)
    if (i >= w) visit(i - w)
    if (i < w * h - w) visit(i + w)
  }
  selection(mask)
}
function box() {
  const mask = new Uint8Array(w * h)
  for (let row = Math.min(y, anchor.y); row <= Math.max(y, anchor.y); row++)
    mask.fill(1, row * w + Math.min(x, anchor.x), row * w + Math.max(x, anchor.x) + 1)
  selection(mask)
}
function apply(i, value, release = false) {
  if (selected && !selected[i]) return
  if (stroke?.channels) {
    if (maps.lock[i]) return
    for (const name of stroke.channels) {
      const dest=name==='cap'?attachedIndex(i,stroke.shift):i
      if (dest<0 || maps.lock[dest] || edits[name][dest]) continue
      if (!stroke.count) record(stroke.channels)
      maps[name][dest] = surface[name]
      edits[name][dest] = 1
      stroke.count++
    }
    return
  }
  const k = key()
  if (k === 'cap' && !front[4 * i + 3]) return
  if (!release) maps[k][i] = k === 'lock' ? (value >= 128 ? 255 : 0) : value
  edits[k][i] = release ? 0 : 1
}
function dab(a, b) {
  const r = clamp($('radius').value, 80),
    value = clamp($('value').value, 255)
  const release = $('tool').value === 'release'
  for (let j = Math.max(0, b - r); j <= Math.min(h - 1, b + r); j++)
    for (let i = Math.max(0, a - r); i <= Math.min(w - 1, a + r); i++)
      if ((j - b) ** 2 + (i - a) ** 2 <= r * r) apply(j * w + i, value, release)
}
function begin(keyboard = false) {
  switch ($('tool').value) {
    case 'gradient':
      return addPoint()
    case 'inspect':
      return inspect()
    case 'select':
      return connected()
    case 'box':
      if (anchor && keyboard) return box()
      anchor = { x, y, keyboard }
      return inspect()
    default:
      if ($('tool').value === 'stamp') {
        $('surface').open = true
        const names = channels()
        if (!surface || !names.length) return message('Sample a surface and choose at least one map.')
        stroke = { x, y, channels: names, count: 0, shift:shiftAtTick() }
      } else {
        record(key())
        stroke = { x, y }
      }
      $('view').value = $('tool').value === 'release' ? 'edits' : 'overlay'
      stop()
      dab(x, y)
      if (keyboard) finish()
      else render()
  }
}
function finish() {
  if (stroke) {
    const count = stroke.count
    stroke = null
    if (count === 0) return message('No eligible pixels. Existing corrections are protected.')
    changed()
    if (count) message(count+' map values corrected · Undo restores the whole stroke.')
  } else if (anchor) box()
}
function move(e) {
  const rect = canvas.getBoundingClientRect()
  const scale = Math.min(rect.width / w, rect.height / h)
  x = clamp(Math.floor((e.clientX - rect.left - rect.width / 2) / scale + w / 2), w - 1)
  y = clamp(Math.floor((e.clientY - rect.top - rect.height / 2) / scale + h / 2), h - 1)
  if (!stroke) return inspect()
  const steps = Math.max(Math.abs(x - stroke.x), Math.abs(y - stroke.y))
  for (let i = 1; i <= steps; i++)
    dab(
      Math.round(stroke.x + ((x - stroke.x) * i) / steps),
      Math.round(stroke.y + ((y - stroke.y) * i) / steps),
    )
  stroke.x = x
  stroke.y = y
  render()
}
canvas.onpointerdown = (e) => {
  if (!e.isPrimary || e.button !== 0 || stroke) return
  canvas.setPointerCapture(e.pointerId)
  move(e)
  begin()
}
canvas.onpointermove = (e) => {
  if (e.isPrimary && !anchor?.keyboard) move(e)
}
canvas.onlostpointercapture = (e) => {
  if (e.isPrimary) finish()
}
canvas.onkeydown = (e) => {
  if (stroke) return
  const step = e.shiftKey ? 10 : 1
  switch (e.key) {
    case 's':
    case 'S':
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (!e.repeat) sampleSurface()
      break
    case 'ArrowLeft':
      x = Math.max(0, x - step)
      break
    case 'ArrowRight':
      x = Math.min(w - 1, x + step)
      break
    case 'ArrowUp':
      y = Math.max(0, y - step)
      break
    case 'ArrowDown':
      y = Math.min(h - 1, y + step)
      break
    case ' ':
      if (!e.repeat) begin(true)
      break
    case 'Enter':
      if ($('tool').value !== 'gradient') return
      if (!e.repeat) $('applyPath').click()
      break
    case 'Backspace':
      if ($('tool').value !== 'gradient') return
      $('backPoint').click()
      break
    case 'Escape':
      if ($('tool').value === 'gradient' && knots.length) $('clearPath').click()
      else selection(null)
      break
    default:
      return
  }
  e.preventDefault()
  inspect()
}
$('map').onchange = () => {
  stop()
  $('view').value = 'overlay'
  render()
}
$('tool').onchange = () => {
  anchor = null
  if ($('tool').value === 'gradient') reviewGradient()
  else render()
}
$('all').onclick = () => selection(null)
$('fill').onclick = () => {
  if (!selected) return
  if (posedCap()) return message('Use the brush view to fill a selection on the original cutout.',true)
  record(key())
  const v = clamp($('value').value, 255)
  for (let i = 0; i < w * h; i++) if (selected[i]) apply(i, v)
  changed()
}
for (const id of ['slider', 'value'])
  $(id).oninput = () => {
    $(id === 'slider' ? 'value' : 'slider').value = clamp($(id).value, 255)
  }
$('regen').onclick = () =>
  run(async () => {
    const k = key(),
      auto = decode((await (await request('suggest', payload())).json())[k])
    record(k)
    let count = 0
    for (let i = 0; i < w * h; i++)
      if ((!selected || selected[i]) && !edits[k][i]) {
        if (maps[k][i] !== auto[i]) count++
        maps[k][i] = auto[i]
      }
    $('view').value = 'overlay'
    changed()
    message('Regenerated ' + k + ' · ' + count + ' pixels changed · corrections preserved.')
  })
// The compiler admits clouds under 64 and precipitation under each z.
function crosses(a,b) {
  return [64,96,188,248].some(z => (a<z)!==(b<z))
}
function compare(plane,label) {
  if (plane.length!==w*h) throw Error('Wrong depth proposal dimensions')
  stop()
  candidate=plane
  proposalName=label
  $('map').value='depth'
  $('view').value='difference'
  render()
}
$('scope').onchange=()=>{if(candidate)compare(candidate,proposalName)}
$('compare').onclick=()=>compare(candidate,proposalName)
$('propose').onclick=()=>run(async()=>{
  const data=await (await request('suggest',payload())).json()
  compare(decode(data.depth),'Horizon '+state.horizon)
})
$('alternative').onclick=()=>$('depthFile').click()
$('depthFile').onchange=()=>run(async()=>{
  const file=$('depthFile').files[0]
  $('depthFile').value=''
  if(!file)return
  const {size,data}=await (await request('mask',file)).json()
  if(size[0]!==w||size[1]!==h)throw Error('Depth must be '+w+' × '+h+'.')
  compare(decode(data),file.name)
})
$('discard').onclick=()=>{
  candidate=null
  if($('view').value==='difference')$('view').value='edges'
  render()
}
$('adopt').onclick=()=>{
  if (!candidate || $('view').value!=='difference') return
  record('depth')
  let count=0
  for(let i=0;i<w*h;i++){
    const d=maps.depth[i], z=candidate[i]
    if (d===z || (selected&&!selected[i]) || edits.depth[i] || maps.lock[i]) continue
    if ($('scope').value==='cross' && !crosses(d,z)) continue
    maps.depth[i]=z
    edits.depth[i]=1
    count++
  }
  changed()
  message('Accepted '+count+' depth corrections. Review normal, shadow and settle before regenerating them.')
}
$('lighting').onclick=()=>run(async()=>{
  const file=await (await request('lighting',payload())).blob()
  download(file,state.weather+'.maplight')
  message('Open '+state.weather+'.maplight in Light desk. Save the project separately to keep editable maps.')
})
$('to-light').onclick = () =>
  run(() => send('light', state.weather + '.maplight', async () => (await request('lighting', payload())).blob()))
$('to-remix').onclick = () => run(() => send('remix', 'Map room painting', () => compile()))
$('import').onclick = () => $('mask').click()
$('mask').onchange = () =>
  run(async () => {
    const file = $('mask').files[0]
    $('mask').value = ''
    if (!file) return
    const { size, data } = await (await request('mask', file)).json()
    if (size[0] !== w || size[1] !== h) throw Error('Mask must be ' + w + ' × ' + h + '.')
    const plane = decode(data)
    record(key())
    let skipped = 0
    for (let i = 0; i < w * h; i++) {
      if (selected && !selected[i]) continue
      if (edits[key()][i]) skipped++
      else apply(i, plane[i])
    }
    $('view').value = 'overlay'
    changed()
    message(
      'Imported as corrections · ' + skipped + ' previous corrections kept. Release them to replace.',
    )
  })

function stop() {
  clearInterval(timer)
  timer = null
  $('play').textContent = 'Play'
}
async function compile(save = false) {
  message('Compiling ' + state.weather + '…')
  const pack = await (await request('build', payload())).blob()
  const raw = await new Response(
    pack.stream().pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer()
  const wasm = await (await fetch('life.wasm')).arrayBuffer()
  program = await openProgram(wasm, new Uint8Array(raw))
  $('play').disabled = false
  $('view').value = 'preview'
  render()
  message(
    state.weather +
      ' · ' +
      pack.size.toLocaleString() +
      ' bytes packed · ' +
      raw.byteLength.toLocaleString() +
      ' decoded · ' +
      new Uint32Array(raw)[5] +
      ' ink layers',
  )
  if (save) download(pack, 'painting.phasepaint')
  return pack
}
// Hand a painting to the published Studio, window to window. Nothing is uploaded.
const studio = 'https://bayleafwalker.github.io'
function send(tool, name, make) {
  // Open first. Browsers block a tab that appears after an await.
  const tab = open(studio + '/phasepaint/studio/' + tool + '/?from=window', '_blank')
  if (!tab) throw Error('Your browser blocked the new tab. Allow pop-ups for this page and try again.')
  let cancel
  const ready = new Promise((done, fail) => {
    const timer = setTimeout(() => fail(Error('The Studio did not open. Check your connection, or export the file instead.')), 30000)
    const hear = (e) => {
      if (e.source === tab && e.origin === studio && e.data?.phasepaint === 'ready') done()
    }
    addEventListener('message', hear)
    cancel = () => {
      clearTimeout(timer)
      removeEventListener('message', hear)
    }
  })
  return Promise.all([make(), ready])
    .then(async ([blob]) => {
      const bytes = new Uint8Array(await blob.arrayBuffer())
      tab.postMessage({ phasepaint: 'painting', name, bytes }, studio)
      message('Sent to the new tab.')
    })
    .catch((e) => {
      tab.close()
      throw e
    })
    .finally(() => cancel())
}
$('compile').onclick = () => run(() => compile())
$('export').onclick = () => run(() => compile(true))
$('view').onchange = () => {
  stop()
  if ($('view').value === 'preview' && !program) {
    $('view').value = 'base'
    render()
    return run(() => compile())
  }
  render()
}
function seek(t) {
  $('tick').value = clamp(t, 4294967295)
  $('scrub').value = $('tick').value
  if (program) $('view').value = 'preview'
  render()
}
$('play').onclick = () => {
  if (timer) return stop()
  $('play').textContent = 'Pause'
  const start = performance.now(),
    t = Number($('tick').value)
  timer = setInterval(() => seek(t + Math.floor(((performance.now() - start) * 12) / 1000)), 1000 / 12)
}
$('tick').onchange = () => {
  stop()
  seek($('tick').value)
}
$('scrub').oninput = () => {
  stop()
  seek($('scrub').value)
}
$('save').onclick = () =>
  run(async () => {
    const blob = await (await request('archive', payload())).blob()
    download(blob, 'painting.zip')
    dirty = false
    message('Project download started · ' + blob.size.toLocaleString() + ' bytes.')
  })
$('open').onclick = () => $('file').click()
$('file').onchange = () =>
  run(async () => {
    const file = $('file').files[0]
    $('file').value = ''
    if (!file || (dirty && !confirm('Discard unsaved changes and open another painting?'))) return
    load(await (await request(/\.zip$/i.test(file.name) ? 'open' : 'png', file)).json())
  })
window.onbeforeunload = (e) => {
  if (dirty) {
    e.preventDefault()
    e.returnValue = true
  }
}
run(async () => load(await (await request('initial')).json()))
