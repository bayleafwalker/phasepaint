import {prepare,renderValidated} from '../../experiments/living/render.mjs'
import {compilePainting} from '../../experiments/living/lifeblood/painting.mjs'
import {director,owners} from '../../experiments/living/direction.mjs'
import {activeEvents} from '../../experiments/living/drivers.mjs'
import {clockSteps,compareTurns} from './clocks.mjs'
import {performanceAt} from './performance.mjs'

const el = id => document.getElementById(id)
const canvas = document.querySelector('canvas')
const toggle = el('toggle')
const read = id => JSON.parse(el(id).textContent)

async function open() {
  const scene = prepare(read('scene'))
  if (scene.version !== 2) throw Error('Expected Living v2')
  const {width,height,clocks,layers} = scene
  const runtime = read('runtime')
  document.querySelector('pre').textContent = runtime.license
  const title = scene.id[0].toUpperCase()+scene.id.slice(1).replaceAll('-',' ')
  document.title = title+' · Phasepaint Player'
  el('title').textContent = title
  el('edition').textContent = width+' × '+height+' px · '+layers.length+' layers'
  canvas.width = width
  canvas.height = height
  canvas.setAttribute('aria-label',title+', '+width+' by '+height+' pixels')
  document.querySelector('figure').style.width = 60*width/height+'vh'
  const context = canvas.getContext('2d')
  if (!context) throw Error('This browser needs Canvas 2D')

  let compiled
  if (typeof WebAssembly !== 'undefined') {
    const bytes = Uint8Array.from(atob(runtime.wasm), c => c.charCodeAt(0))
    compiled = compilePainting(scene,await WebAssembly.compile(bytes))
  }
  const axes = clockSteps(scene)
  const controls = director()
  const rows = new Map()
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let elapsed = 0, last, animation, playing = false, pixel, previous
  let base, phases

  function inspect() {
    el('point').hidden = el('cursor').hidden = !pixel
    if (!pixel) return
    const [x,y] = pixel
    el('cursor').style.left = (x+.5)/width*100+'%'
    el('cursor').style.top = (y+.5)/height*100+'%'
    const stack = owners(scene,phases,x,y)
    const describe = o => o.clock ? o.id+' ('+o.clock+' · pose '+(o.pose+1)+'/'+o.count+')' : o.id
    document.querySelector('output').textContent = x+', '+y+' · '+
      (stack.map(describe).join(' over ') || 'Transparent')
  }

  function show() {
    // The director works with exact BigInt ratios, including releases with
    // offsets. Keep the driver's sample separate from all manual overrides.
    const host = performanceAt(scene,Math.floor(elapsed))
    base = Object.fromEntries(clocks.map(({id}) => [id,host[id].map(BigInt)]))
    phases = controls.at(base)
    let changed = previous === undefined
    for (const [id,row] of rows) {
      const {slider,turn,hold} = row
      const pair = phases[id]
      const index = axes[id].findLastIndex(stop => compareTurns(stop,pair)<=0)
      if (row.index !== index) {
        changed = true
        row.index = index
      }
      slider.value = index
      hold.checked = controls.mode(id)==='Pinned'
      if (turn !== document.activeElement) turn.value = pair.join('/')
      slider.setAttribute('aria-valuetext',pair.join('/')+' turn')
    }
    const wasm = Boolean(compiled) && Object.values(phases).every(([,d]) => d <= 0xffffffffn)
    el('engine').textContent = wasm ? 'Phaseblood · WebAssembly' : 'Living · JavaScript'
    if (changed || previous !== wasm) {
      const rgba = wasm ? compiled(phases) : renderValidated(scene,phases)
      context.putImageData(new ImageData(rgba,width,height),0,0)
      previous = wasm
    }
    const events = activeEvents(scene,phases)
    el('events').textContent = events.length ? 'Active · '+events.join(', ') : ''
    inspect()
  }
  function tick(now) {
    if (last !== undefined) elapsed += (now-last)*Number(el('speed').value)
    last = now
    show()
    animation = requestAnimationFrame(tick)
  }
  function schedule() {
    cancelAnimationFrame(animation)
    last = undefined
    if (playing && !document.hidden) animation = requestAnimationFrame(tick)
  }
  function play(run) {
    playing = run
    if (run) { pixel = null; inspect() }
    toggle.textContent = run ? 'Pause' : 'Play'
    toggle.classList.toggle('running',run)
    schedule()
  }
  function set(id,pair,pin) {
    controls.set(id,pair.map(BigInt),base,pin)
    el('error').hidden = true
    show()
  }
  for (const [index,{id}] of clocks.entries()) {
    const row = document.createElement('div')
    row.className = 'clock'
    row.innerHTML = '<label></label><input type="range" min="0"><input class="turn" title="Exact turn as numerator/denominator"><label><input type="checkbox"> Hold</label>'
    const [name,slider,turn,label] = row.children
    const hold = label.firstChild
    name.textContent = id
    name.htmlFor = slider.id = 'phase-'+index
    slider.max = axes[id].length-1
    slider.disabled = axes[id].length < 2
    hold.setAttribute('aria-label','Hold '+id)
    turn.setAttribute('aria-label','Exact turn for '+id)
    slider.oninput = () => {
      play(false)
      set(id,axes[id][slider.value],hold.checked)
    }
    hold.onchange = () => set(id,phases[id],hold.checked)
    turn.onfocus = () => play(false)
    turn.onkeydown = event => {
      if (event.key === 'Escape') turn.value = phases[id].join('/')
      if (event.key === 'Enter' || event.key === 'Escape') turn.blur()
    }
    turn.onchange = () => {
      const text = turn.value.trim()
      if (!/^-?[0-9]{1,32}\/[0-9]{1,32}$/.test(text) || BigInt(text.split('/')[1])===0n) {
        turn.value = phases[id].join('/')
        el('error').textContent = 'Use a fraction with a positive denominator, such as 5/12.'
        el('error').hidden = false
        return
      }
      set(id,text.split('/'),hold.checked)
      turn.value = phases[id].join('/')
    }
    rows.set(id,{slider,turn,hold})
    el('clocks').append(row)
  }

  toggle.onclick = () => play(!playing)
  el('reset').onclick = () => {
    play(false)
    controls.reset()
    elapsed = 0
    pixel = null
    el('error').hidden = true
    show()
  }
  el('clear').onclick = () => { pixel = null; inspect(); canvas.focus({preventScroll:true}) }
  canvas.onclick = event => {
    play(false)
    const box = canvas.getBoundingClientRect()
    pixel = [Math.floor((event.clientX-box.x)*width/box.width),Math.floor((event.clientY-box.y)*height/box.height)]
    inspect()
  }
  canvas.onkeydown = event => {
    const step = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key]
    if (!step) return
    event.preventDefault()
    play(false)
    const [x,y] = pixel ?? [0,0]
    pixel = [Math.max(0,Math.min(width-1,x+step[0])),Math.max(0,Math.min(height-1,y+step[1]))]
    inspect()
  }
  document.addEventListener('keydown',event => {
    if (event.target.matches('button,input,select,summary') || event.repeat) return
    if (event.key === 'Escape') el('clear').click()
    if (event.key === ' ' && clocks.length) { event.preventDefault(); play(!playing) }
  })
  document.addEventListener('visibilitychange',schedule)
  motion.addEventListener('change',() => { if (motion.matches) play(false) })
  el('events').hidden = !scene.events.length
  document.querySelector('.transport').hidden = !clocks.length
  show()
  document.querySelector('main').hidden = false
  if (clocks.length && !motion.matches) play(true)
}

open().catch(error => {
  el('error').textContent = 'Cannot open this painting. '+error.message
  el('error').hidden = false
})
