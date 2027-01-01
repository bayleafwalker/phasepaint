// Appended to the existing program reader in a single offline module.
const $ = selector => document.querySelector(selector)
const packs = Array.from(document.querySelectorAll('.pack'),node => node.textContent)
const statusLine = $('#status')
const max = (1n << 64n) - 1n
let catalog, wasmBytes, current, repairIndex, queued, busy = false
let requested = 0
let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches
let base = 0n, anchor, animation

async function hash(bytes) {
  const value = await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(value), x => x.toString(16).padStart(2,'0')).join('')
}

async function checked(data, asset) {
  if (typeof data === 'string') {
    if (data.length !== 4*Math.ceil(asset.bytes/3)) throw Error('Wrong encoded length')
    data = Uint8Array.from(atob(data), c => c.charCodeAt(0))
  }
  if (data.length !== asset.bytes || await hash(data) !== asset.sha256)
    throw Error('SHA-256 mismatch')
  return data
}

// Older browsers, including Chrome 123, cannot iterate a ReadableStream directly.
async function* chunksOf(stream) {
  const reader = stream.getReader()
  try {
    for (;;) {
      const {done,value} = await reader.read()
      if (done) return
      yield value
    }
  } finally { await reader.cancel() }
}
async function inflate(bytes, asset) {
  if (asset.bytes < 32 || asset.bytes > 32*1024*1024) throw Error('Invalid decoded budget')
  const result = new Uint8Array(asset.bytes)
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  let used = 0
  for await (const chunk of chunksOf(stream)) {
    if (used + chunk.length > result.length) throw Error('Decoded budget exceeded')
    result.set(chunk,used)
    used += chunk.length
  }
  if (used !== result.length) throw Error('Truncated pack')
  return checked(result,asset)
}

function draw(state, t) {
  const {program, context} = state
  const events = program.events(t)
  context.putImageData(new ImageData(program.draw(t),program.width,program.height),0,0)
  state.tick = t
  state.events = events
}

function showTurns() {
  if (!current || !$('details').open) return
  const entry = catalog.entries[current.index]
  $('#turns').textContent = entry.clocks.map(c => {
    const n = (current.tick * BigInt(c.step) + BigInt(c.initial)) % BigInt(c.modulus)
    return c.id+' at '+n+'/'+c.modulus+' turn'
  }).join('\n')
}

function describe() {
  showTurns()
  const {events,tick} = current
  $('#now').textContent = tick+' at '+catalog.hz+' Hz'
  $('#events').textContent = 'Active events · '+(events.join(', ') || 'none')
  $('#play').textContent = playing ? 'Pause' : 'Play'
}

function advance(now) {
  const t = base + BigInt(Math.floor(Math.max(0,now-anchor)*catalog.hz/1000))
  if (t >= max) return seek(max)
  if (t !== current.tick) {
    draw(current,t)
    describe()
  }
  animation = requestAnimationFrame(advance)
}

function resume() {
  cancelAnimationFrame(animation)
  if (!current) return
  base = current.tick
  anchor = performance.now()
  describe()
  if (playing && !document.hidden) animation = requestAnimationFrame(advance)
}

function seek(t) {
  playing = false
  draw(current,t < 0n ? 0n : t > max ? max : t)
  $('#seek').setCustomValidity('')
  $('#seek').value = current.tick
  resume()
}

function information(entry, elapsed) {
  const clocks = entry.clocks.map(c =>
    c.id+' · slot '+c.slot+' · '+c.seconds.join('/')+' s · offset '+c.offset.join('/')+' turn'+(c.step===0 ? ' (held at this rate)' : ''))
  return [
    entry.width+' × '+entry.height+' · '+entry.features.join(', '),
    ...clocks,
    ...entry.events.map(e => e.id+' on '+e.clock+' ['+e.start.join('/')+', '+e.end.join('/')+')'),
    '', catalog.output, ...Object.values(catalog.hosts),'',
    entry.pack.path+' · '+entry.pack.bytes+' bytes → '+entry.decoded.bytes+' bytes',
    'RGBA frame '+(entry.width*entry.height*4)+' bytes · '+catalog.profile.storage,
    'Load and first frame verification '+elapsed.toFixed(1)+' ms',
    'Program SHA-256 '+entry.decoded.sha256,
    'Source SHA-256 '+entry.source.sha256
  ].join('\n')
}

// Bound outstanding decoders to one. A new request supersedes every older
// candidate, including a failed repair, without touching the displayed state.
async function select(index, file) {
  requested = index
  queued = {index,file}
  $('#repair').hidden = true
  statusLine.textContent = 'Opening '+catalog.entries[index].id+'…'
  if (busy) return
  busy = true
  while (queued) {
    const job = queued
    queued = null
    const entry = catalog.entries[job.index]
    try {
      const start = performance.now()
      if (job.file && job.file.size !== entry.pack.bytes) throw Error('Wrong file size')
      const data = job.file ? new Uint8Array(await job.file.arrayBuffer()) : packs[job.index]
      const gzip = await checked(data,entry.pack)
      if (queued) continue
      const decoded = await inflate(gzip,entry.decoded)
      if (queued) continue
      const program = await openProgram(wasmBytes,decoded)
      if (program.width !== entry.width || program.height !== entry.height || program.hz !== catalog.hz)
        throw Error('Playback profile mismatch')
      const canvas = document.createElement('canvas')
      canvas.width = program.width
      canvas.height = program.height
      canvas.setAttribute('aria-label',entry.id)
      const candidate = {index:job.index,program,context:canvas.getContext('2d',{alpha:false})}
      draw(candidate,0n)
      if (await hash(program.draw(0n)) !== entry.firstFrameSHA256) throw Error('First frame mismatch')
      if (queued) continue
      const info = information(entry,performance.now()-start)
      if (job.file) packs[job.index] = gzip
      $('#stage').replaceChildren(canvas)
      current = candidate
      $('#name').textContent = entry.id.replaceAll('-',' ')
      $('#info').textContent = info
      $('#seek').value = '0'
      $('#seek').setCustomValidity('')
      $('form').hidden = false
      Array.from($('nav').children).forEach((el,i) => el.setAttribute('aria-current',i===job.index))
      statusLine.textContent = ''
      resume()
    } catch (error) {
      if (queued) continue
      requested = current?.index ?? job.index
      repairIndex = job.index
      statusLine.textContent = entry.pack.path+' — '+error.message+'. Choose another painting or retry with the original pack.'
      $('#repair').hidden = false
    }
  }
  busy = false
}

async function startGallery() {
  const source = $('#catalog').textContent
  if (await hash(new TextEncoder().encode(source)) !== digest) throw Error('Damaged collection index')
  catalog = JSON.parse(source)
  wasmBytes = await checked(binary,catalog.runtime)
  catalog.entries.forEach((entry,index) => {
    const button = document.createElement('button')
    button.textContent = entry.id.replaceAll('-',' ')
    const stripe = document.createElement('i')
    for (const color of entry.palette) {
      const swatch = document.createElement('b')
      swatch.style.backgroundColor = color
      stripe.append(swatch)
    }
    button.append(stripe)
    button.onclick = () => select(index)
    $('nav').append(button)
  })
  $('#file').onchange = e => {
    const file = e.target.files[0]
    if (file) select(repairIndex,file)
    e.target.value = ''
  }
  $('details').ontoggle = showTurns
  $('#play').onclick = () => { playing = !playing; resume() }
  $('#back').onclick = () => seek(current.tick-1n)
  $('#next').onclick = () => seek(current.tick+1n)
  $('#seek').oninput = e => e.target.setCustomValidity('')
  $('form').onsubmit = e => {
    e.preventDefault()
    const field = $('#seek')
    const tick = BigInt(field.value)
    if (tick <= max) return seek(tick)
    field.setCustomValidity('Maximum sample is '+max)
    field.reportValidity()
  }
  document.addEventListener('visibilitychange',resume)
  document.addEventListener('keydown',e => {
    if (e.target.matches('input') || e.altKey || e.ctrlKey || e.metaKey) return
    const n = catalog.entries.length
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      select((requested+n+(e.key==='ArrowLeft' ? -1 : 1))%n)
    } else if (current && e.key === ' ' && !e.target.matches('button,summary')) {
      e.preventDefault()
      $('#play').click()
    }
  })
  await select(0)
}

startGallery().catch(error => {
  statusLine.textContent = error.message+'. Reopen a verified copy in a browser with Web Crypto, Wasm and gzip support.'
})
