import {material,openPainting,demo,project,validate,restore,resolve,swatch,pigment,bindings,weathers,lightAt} from './light.mjs'
import {studio} from '../../experiments/living/shell/shell.mjs'
import {send,receive} from '../../experiments/living/shell/handoff.mjs'
import {surface,png,compress,rec2020} from './output.mjs'

const $ = id => document.getElementById(id)
const root = '../../experiments/living/'
async function get(path) {
  const response = await fetch(root+path)
  if (!response.ok) throw Error(path+' unavailable')
  return response
}
const wasm = get('lifeblood/life.wasm').then(r=>r.arrayBuffer())
const collection = get('collection.living').then(r=>r.json())
const time = t => [Math.floor(t/60),t%60].map(n=>String(n).padStart(2,'0')).join(':')
const list = text => text.trim().split(/[,\s]+/).map(x=>x ? Number(x) : NaN)
const warning = text => $('message').textContent=text
const options = (id,values) => $(id).replaceChildren(...values.map(x=>new Option(x,x)))
const ink = () => material(p,selected)
const curve = () => p.curves[ink().curve]
const keys = () => curve()[$('bank').value]
const undo=[], redo=[]
function record(stack,snapshot) {
  stack.push(snapshot)
  let size=0
  for (let i=stack.length-1;i>=0;i--) {
    size+=stack[i].length
    if (i<stack.length-40 || (size>16*1024**2 && i!==stack.length-1)) {
      stack.splice(0,i+1)
      break
    }
  }
}
let pack,p,selected,original,view,owners,palette,lastSample,revision=0
let play = new Set()
function pause() {
  play.clear()
  buttons()
}
function buttons() {
  for (const id of ['day','motion','cycle']) {
    $(id+'Play').textContent = (play.has(id)?'Pause ':'Play ')+(id==='cycle'?'shimmer':id)
  }
  $('undo').disabled=!undo.length
  $('redo').disabled=!redo.length
}
function edit(change,refresh=true) {
  const old = JSON.stringify(p)
  try {
    change()
    validate(pack,p)
    record(undo,old)
    redo.length=0
    warning('')
  } catch (e) {
    p=JSON.parse(old)
    warning(e.message)
    refresh=true
  }
  if (refresh) sync()
  draw()
}
function history(from,to) {
  if (!from.length) return
  pause()
  record(to,JSON.stringify(p))
  p=JSON.parse(from.pop())
  $('bank').value=ink().weather==='live'?p.weather:ink().weather
  sync()
  draw()
}
$('undo').onclick=()=>history(undo,redo)
$('redo').onclick=()=>history(redo,undo)

function chip(title,active,click) {
  const b=document.createElement('button')
  b.title=title
  b.setAttribute('aria-label',title)
  b.setAttribute('aria-pressed',active)
  b.onclick=click
  return b
}
let picked
function select(i,pixel=null) {
  selected=i
  picked=pixel
  $('bank').value=ink().weather==='live'?p.weather:ink().weather
  $('pixel').textContent='· '+(pixel?pixel.join(', '):'pick a pixel')
  sync()
  draw()
}
function preview() {
  view=surface($('before').checked?'srgb':$('display').value)
  $('stage').replaceChildren(view.canvas)
  view.canvas.onclick=e=>{
    const rect=view.canvas.getBoundingClientRect()
    const x=Math.floor((e.clientX-rect.left)*pack.width/rect.width)
    const y=Math.floor((e.clientY-rect.top)*pack.height/rect.height)
    if (x>=0 && x<pack.width && y>=0 && y<pack.height) select(owners[y*pack.width+x],[x,y])
  }
  draw()
}
const numeric=['sky','emission','wet','haze','delay','offset','sdr']
function sync() {
  const m=ink()
  const linked=m.follow!==undefined
  $('origin').hidden=$('detach').hidden=!linked
  $('origin').textContent=linked?'Edit light of '+p.inks[m.follow].name:''
  for (const id of ['local','curve','delay','offset','day','cycle','wet','sky','haze','emission','pin','gains','set','remove','key'])
    $(id).disabled=linked
  options('ink',p.inks.map(x=>x.id+' · '+x.name))
  $('ink').selectedIndex=selected
  $('chips').replaceChildren(...p.inks.map(x=>chip(x.id+' · '+x.name,x.id===selected,()=>select(x.id))))
  for (const id of [...numeric,'day','cycle','name','base']) $(id).value=m[id]
  $('gains').value=m.gains.map(v=>Array.isArray(v)?v.join('/'):v).join(', ')
  $('offset').max=m.gains.length-1
  $('color').value=swatch(m.base)
  $('pin').checked=m.pin
  $('local').value=m.weather
  for (const id of ['strength','exposure','shoulder','weather']) $(id).value=p[id]
  options('curve',p.curves.map((c,i)=>i+' · '+c.name))
  $('curve').selectedIndex=m.curve
  const count=p.inks.filter(x=>material(p,x.id).curve===m.curve).length
  $('sharing').textContent=count+' bound ink'+(count===1?'':'s')+' · '+m.day+' clock · '+m.weather+' weather'
  $('split').disabled=linked || count===1
  syncKeys()
}
function syncKeys() {
  $('keys').replaceChildren(...keys().map(([t,rgb])=>{
    const b=chip(time(t),p.minute===t,()=>{pause();p.minute=t;draw()})
    b.style.background=swatch(rgb)
    return b
  }))
  const stops=Array.from({length:97},(_,i)=>swatch(lightAt(keys(),[i,96])))
  $('strip').style.background='linear-gradient(to right,'+stops.join(',')+')'
}
function clipped(rgb,max=1) { return rgb.some(x=>x< -1e-6 || x>max+1e-6) }
function draw() {
  buttons()
  if (p.sample!==lastSample) {
    owners=pack.owners(BigInt(p.sample))
    lastSample=p.sample
  }
  palette=resolve(pack,p)
  const before=$('before').checked
  const active=before?original:palette
  const flags=active.map(c=>view.mode==='hdr'?c.linear.some(x=>x<0):clipped(view.mode==='p3'?c.wide:c.sdr))
  const show=$('clip').checked && !before
  const marker={bytes:[255,0,255],wide:[1,0,1],linear:[1,0,1]}
  view.draw(pack.width,pack.height,owners,show?active.map((c,i)=>flags[i]?marker:c):active)
  const count=flags.filter(Boolean).length
  const headroom=active.filter(c=>c.linear.some(v=>v>1+1e-6)).length
  $('status').textContent=pack.full.width+' × '+pack.full.height+(pack.full.width===pack.width?'':', shown at '+pack.width+' × '+pack.height)+' · '+view.label+' · '+count+' clipped inks'+
    (show?' in magenta':'')+' · '+palette.filter(c=>clipped(rec2020(c.linear),10000/203)).length+' outside PQ export · '+headroom+' above reference white'
  const c=palette[selected]
  $('gamut').textContent=clipped(c.sdr)?'sRGB clips':clipped(c.wide)?'P3 clips':'In SDR gamut'
  $('result').textContent=(ink().pin?'Pinned':'Slot '+c.slot)+' · linear P3 '+c.linear.map(x=>x.toFixed(4)).join('  ')+' · SDR '+c.bytes.join(' ')
  palette.forEach((c,i)=>$('chips').children[i].style.background='rgb('+c.bytes.join(',')+')')
  for (const id of ['sample','minute','shimmer']) if (id!=='sample' || document.activeElement!==$(id)) $(id).value=p[id]
  $('time').value=$('keytime').value=time(p.minute)
  if (document.activeElement!==$('key')) $('key').value=lightAt(keys(),[p.minute,1440])
  $('remove').disabled=ink().follow!==undefined || keys().length===1 || !keys().some(k=>k[0]===p.minute)
  keys().forEach(([t],i)=>$('keys').children[i].setAttribute('aria-pressed',t===p.minute))
}

for (const id of ['weather','bank']) options(id,weathers)
options('local',['live',...weathers])
$('bank').onchange=()=>{syncKeys();draw()}
$('ink').onchange=()=>select($('ink').selectedIndex)
$('origin').onclick=()=>select(ink().follow)
$('detach').onclick=()=>edit(()=>{
  const m=structuredClone(ink())
  delete m.follow
  p.inks[selected]=m
})
$('curve').onchange=()=>edit(()=>ink().curve=$('curve').selectedIndex)
$('split').onclick=()=>edit(()=>{
  const c=structuredClone(curve())
  c.name=ink().name
  const free=p.curves.findIndex((_,i)=>!p.inks.some(x=>x.curve===i))
  const i=free<0?p.curves.length:free
  p.curves[i]=c
  ink().curve=i
})
$('set').onclick=()=>edit(()=>{
  const rgb=list($('key').value)
  curve()[$('bank').value]=[...keys().filter(k=>k[0]!==p.minute),[p.minute,rgb]].sort((a,b)=>a[0]-b[0])
})
$('remove').onclick=()=>edit(()=>curve()[$('bank').value]=keys().filter(k=>k[0]!==p.minute))
$('key').onfocus=pause
$('key').onkeydown=e=>{ if (e.key==='Enter') {e.preventDefault(); $('key').blur(); $('set').click()} }
$('color').onchange=()=>edit(()=>p.inks[selected].base=pigment($('color').value))
$('pin').onchange=()=>edit(()=>ink().pin=$('pin').checked)
$('local').onchange=()=>edit(()=>{
  ink().weather=$('local').value
  $('bank').value=ink().weather==='live'?p.weather:ink().weather
})
for (const id of numeric) $(id).onchange=()=>edit(()=>p.inks[selected][id]=$(id).valueAsNumber)
for (const id of ['base','gains']) $(id).onchange=()=>edit(()=>{
  p.inks[selected][id]=id==='base'?list($(id).value):$('gains').value.split(',').map(token=>
    token.includes('/') ? token.split('/').map(x=>x.trim()?Number(x):NaN) : token.trim()?Number(token):NaN)
  if (id==='gains') ink().offset%=ink().gains.length
})
for (const id of ['name','day','cycle']) $(id).onchange=()=>edit(()=>p.inks[selected][id]=$(id).value)
for (const id of ['exposure','shoulder']) $(id).onchange=()=>edit(()=>p[id]=$(id).valueAsNumber)
$('weather').onchange=()=>edit(()=>{p.weather=$('bank').value=$('weather').value})
$('strength').oninput=()=>{p.strength=$('strength').valueAsNumber; draw()}
$('before').onchange=$('display').onchange=preview
$('clip').onchange=draw
$('zoom').onclick=()=>{$('zoom').textContent=$('stage').classList.toggle('actual')?'Fit':'1 ×'}
$('sample').onfocus=()=>play.delete('motion')
$('sample').onchange=()=>{
  edit(()=>p.sample=$('sample').value.trim(),false)
  $('sample').value=p.sample
}
for (const [id,delta] of [['prev',-1n],['next',1n]]) $(id).onclick=()=>{
  play.delete('motion')
  const t=BigInt(p.sample)+delta
  if (t>=0n && t<=0xffffffffffffffffn) p.sample=String(t)
  draw()
}
for (const id of ['minute','shimmer']) $(id).oninput=()=>{
  play.delete(id==='minute'?'day':'cycle')
  p[id]=$(id).valueAsNumber
  draw()
}
let last,request
function tick(now) {
  now=Math.max(last,now)
  request=null
  if (!play.size) return
  for (const [id,rate,period] of [['day',72,1440],['cycle',2048,4096],['motion',pack.hz,0]]) {
    if (!play.has(id)) continue
    const steps=Math.floor(now*rate/1000)-Math.floor(last*rate/1000)
    if (id==='motion') p.sample=String(BigInt.asUintN(64,BigInt(p.sample)+BigInt(steps)))
    else {
      const field=id==='day'?'minute':'shimmer'
      p[field]=(p[field]+steps)%period
    }
  }
  last=now
  draw()
  request=requestAnimationFrame(tick)
}
for (const id of ['motion','day','cycle']) $(id+'Play').onclick=()=>{
  if (!play.delete(id)) play.add(id)
  buttons()
  if (!request) {last=performance.now();request=requestAnimationFrame(tick)}
}

async function run(action) {
  try { await action() } catch (e) { warning(e.message) }
}
async function load(file) {
  const turn=++revision
  const name=$('scene').value
  const blob=file || await (await get('lifeblood/programs/'+name+'.qfp.gz')).blob()
  const {pack:next,materials,source:map}=await openPainting(await wasm,blob)
  const fresh=project(next)
  const source=file?null:(await collection).entries.find(x=>x.scene.id===name).scene
  const scene=file?(materials??fresh):demo(next,source.layers.map(x=>x.id))
  validate(next,scene)
  if (turn!==revision) return
  pause()
  pack=next
  picked=null
  p=scene
  original=resolve(pack,fresh)
  undo.length=redo.length=0
  lastSample=null
  selected=file?1:Math.min(name==='north-mole'?36:3,scene.inks.length-1)
  $('bank').value=scene.weather
  $('geometry').textContent=map ? 'Map room · '+map.source.slice(0,12)+' · '+map.weather+
    ' geometry. Weather controls the light. Recompile in Map room to change particles.' : ''
  $('pixel').textContent='· pick a pixel'
  $('before').checked=false
  for (const id of ['day','cycle']) {
    options(id,bindings(pack))
    if(map) map.clocks.forEach((clock,i)=>$(id).options[2+i].textContent=clock)
    if (!file && scene.inks[1].name!=='Layer 1') {
      source.clocks.slice(0,next.clocks.length).forEach((clock,i)=>$(id).options[2+i].textContent=clock.id)
    }
  }
  if (file) {
    $('scene').querySelector('[value="custom"]')?.remove()
    $('scene').add(new Option(file.name,'custom'))
    $('scene').value='custom'
  } else $('scene').querySelector('[value="custom"]')?.remove()
  warning('')
  sync()
  preview()
  document.querySelector('main').hidden=false
}
$('scene').onchange=()=>run(()=>load())
for (const [button,input] of [['open','file'],['load','sidecar']]) {
  $(button).onclick=()=>$(input).click()
  $(input).onchange=()=>run(async()=>{
    const file=$(input).files[0]
    $(input).value=''
    if (!file) return
    if (input==='file') return load(file)
    if (file.size>8*1024**2) throw Error('Lighting file exceeds 8 MiB')
    const turn=revision
    const text=await file.text()
    if (revision!==turn) return
    const result=restore(pack,text)
    if (result.warning) {
      warning(result.warning.split(' — original SDR')[0]+' — kept current lighting. Use Original for SDR.')
      return
    }
    pause()
    edit(()=>{p=result.project;$('bank').value=p.weather;$('before').checked=false})
    preview()
  })
}
function download(blob,name) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob)
  a.download=name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
$('save').onclick=()=>run(()=>{
  const blob=new Blob([JSON.stringify(p)],{type:'application/json'})
  if (blob.size>8*1024**2) throw Error('Over 8 MiB — reduce the number of keys before saving')
  download(blob,'painting.light.json')
  saved=JSON.stringify(light())
})
$('bake').onclick=()=>run(async()=>{
  download(new Blob([await compress(pack.bake(palette))]),'lit.phasepaint')
})
$('export').onclick=()=>run(async()=>{
  const mode=$('format').value
  download(await png(pack,owners,palette,mode),'painting-'+mode+'.png')
})
$('to-remix').onclick=()=>run(()=>send('remix','lit painting',async()=>pack.bake(palette)))
// The unlit painting goes along, so its lighting keeps following the day.
$('to-ambient').onclick=()=>run(()=>send('ambient',$('scene').selectedOptions[0].textContent,async()=>({bytes:pack.source(),light:JSON.stringify(p)})))
// Time, sample and shimmer are where you are looking. Everything else is work.
const light=()=>({...p,minute:0,sample:'0',shimmer:0})
let saved
studio('light',{undo:()=>history(undo,redo),redo:()=>history(redo,undo),
  unsaved:()=>undo.length>0&&JSON.stringify(light())!==saved})
await run(()=>load())
await run(async()=>{
  const incoming=await receive()
  if(incoming)await load(new File([incoming.bytes],incoming.name))
})
$('witness').onclick=()=>run(()=>{
  pause()
  if ($('before').checked || $('clip').checked) throw Error('Disable Original and Mark clipping to save a meter sample.')
  if (!picked) throw Error('Pick a visible pixel in the painting first.')
  const [x,y]=picked
  if (owners[y*pack.width+x]!==selected) throw Error('The active ink moved. Pick the pixel again.')
  const blob=new Blob([JSON.stringify({version:1,x,y,ink:selected,project:p})],{type:'application/json'})
  if (blob.size>8*1024**2) throw Error('Meter sample exceeds 8 MiB')
  warning('')
  download(blob,'painting.meter.json')
})
