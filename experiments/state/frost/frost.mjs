import {openGrowth} from './grow.mjs'

const $ = id => document.getElementById(id)
const stage = $('stage'), say = text => { $('report').textContent = text }
const MAX = (1n << 64n) - 1n
const bytes = async (url, max) => {
  const r = await fetch(new URL(url, import.meta.url))
  if (!r.ok) throw Error(`${url}: ${r.status}`)
  const b = new Uint8Array(await r.arrayBuffer())
  if (b.length > max) throw Error(`${url} is too large`)
  return b
}

const views = new Map()
let file, runtime, period, shown
let clock = {tick: 0n, at: 0, rate: 12, running: false}

const now = () => {
  const t = clock.tick + BigInt(clock.running ? Math.max(0, Math.floor((Date.now() - clock.at) * clock.rate / 1000)) : 0)
  return t > MAX ? MAX : t
}

function close(view) {
  view.worker.terminate()
  view.canvas.remove()
  views.delete(view.season)
}

function prepare(season) {
  if (views.has(season) || season * period > MAX) return
  const canvas = Object.assign(document.createElement('canvas'), {width: 1720, height: 720})
  canvas.dataset.season = season
  stage.append(canvas)
  const worker = new Worker(new URL('season-worker.mjs', import.meta.url), {type: 'module'})
  const view = {season, canvas, worker, ready: false}
  views.set(season, view)
  const fail = why => { close(view); if (shown === view) shown = null; say(`This season could not open: ${why}`) }
  worker.onerror = e => { e.preventDefault(); fail(e.message || 'worker unavailable') }
  worker.onmessage = ({data}) => {
    if (data.error) return fail(data.error)
    if (data.ready) { view.ready = true; stage.dispatchEvent(new CustomEvent('ready', {detail: {season, ms: data.ready}})); return follow() }
    // Swap only after the new canvas holds a picture. The old one keeps its last frame until then.
    if (shown !== view && now() / period === season) {
      canvas.classList.add('shown')
      shown?.canvas.classList.remove('shown')
      shown = view
      follow()
    }
    label(data.tick)
    stage.dispatchEvent(new CustomEvent('paint', {detail: {season, ...data}}))
  }
  const target = canvas.transferControlToOffscreen()
  worker.postMessage({file, runtime, season, canvas: target}, [target])
  worker.postMessage({clock})
}

// Keep the current season and, once it shows, the one after it.
function follow() {
  const season = now() / period
  prepare(season)
  if (shown?.season === season) prepare(season + 1n)
  for (const v of [...views.values()])
    if (v !== shown && v.season !== season && v.season !== season + 1n) close(v)
  if (shown && shown.season !== season && views.get(season)?.canvas.classList.contains('shown')) close(shown)
}

function label(tick) {
  const n = Number(tick % period), half = Number(period) / 2
  if (document.activeElement !== $('when') || clock.running) $('when').value = n
  $('season').textContent = `Season ${(tick / period).toLocaleString('en')}`
  say(n < half ? 'Freezing' : 'Thawing')
}

function set(change) {
  clock = {...clock, tick: now(), at: Date.now(), ...change}
  $('play').textContent = clock.running ? 'Pause' : 'Play'
  for (const v of views.values()) v.worker.postMessage({clock: {...clock, running: clock.running && !document.hidden}})
  follow()
}

$('play').onclick = () => set({running: !clock.running})
$('speed').onchange = e => set({rate: 12 * e.target.value})
$('when').oninput = e => set({tick: now() / period * period + BigInt(e.target.value)})
$('next').onclick = () => set({tick: (now() / period + 1n) * period + period / 4n})
$('live').onclick = () => { $('speed').value = 1; set({tick: BigInt(Math.floor(Date.now() * 12 / 1000)), rate: 12, running: true}) }
document.addEventListener('visibilitychange', () => set({}))
setInterval(() => { if (clock.running && !document.hidden) follow() }, 250)

try {
  if (!HTMLCanvasElement.prototype.transferControlToOffscreen) throw Error('this browser cannot draw in a worker')
  ;[file, runtime] = await Promise.all([bytes('cove.gr01', 4 << 20), bytes('../../../web/runtime-fast.wasm', 4 << 20)])
  period = BigInt((await openGrowth(file)).period)
  $('when').max = Number(period) - 1
  const asked = new URLSearchParams(location.hash.slice(1)).get('tick')
  const tick = /^\d{1,20}$/.test(asked ?? '') && BigInt(asked) <= MAX ? BigInt(asked) : BigInt(Math.floor(Date.now() * 12 / 1000))
  for (const c of document.querySelectorAll('nav button,nav input,nav select')) c.disabled = false
  set({tick, running: asked === null && !matchMedia('(prefers-reduced-motion: reduce)').matches})
} catch (error) { say(`The painting could not open: ${error.message}`) }
