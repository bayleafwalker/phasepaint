import {openPaintingFile,unpackPainting,gzipPainting,remixProgram,fitPicture} from '../../experiments/living/lifeblood/painting-file.mjs'
import {ferry} from '../../experiments/living/ferry/scene.mjs'
import {glasswater} from '../../experiments/living/crossing/glasswater.mjs'
import {beacon} from '../../experiments/living/beacon.mjs'
import {studio} from '../../experiments/living/shell/shell.mjs'
import {receive} from '../../experiments/living/shell/handoff.mjs'
import {paintings,speeds,normal,shapes,fresh,encode,decode,frame,shift,toHex,toInk,pack,unpack,ART} from './recipe.mjs'

const $=id=>document.getElementById(id)
const living=new URL('../../experiments/living/',import.meta.url)
const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d',{alpha:false})
const fetched=async path=>{
  const r=await fetch(new URL(path,living))
  if(!r.ok)throw Error('This painting could not be loaded. Check your connection and try again.')
  return r
}
const wasm=fetched('lifeblood/life.wasm').then(r=>r.arrayBuffer())
// Names come from the editable scenes. A file has only its colours and clocks.
const scenes={'last-ferry':async()=>ferry(),'glasswater':async()=>glasswater(),'north-mole':async()=>beacon(),
  'reed-light':async()=>(await fetched('scene.json')).json()}

let recipe,program,reader,groups,clockNames,custom=null,art=null,serial=0,addressing
let playing=!matchMedia('(prefers-reduced-motion: reduce)').matches,tick=0,last=0,shown=null
const say=text=>{$('notice').textContent=text}

const inks=()=>{
  const out=[]
  groups.forEach(({colour,at},g)=>{
    const ink=toInk(recipe.inks[g]??shift(colour,recipe.hue,recipe.light))
    for(const i of at)out[i]=ink
  })
  return out
}
async function retime(){
  const turn=++serial
  const next=await openPaintingFile(await wasm,remixProgram(program,{speeds:recipe.speeds.map(s=>speeds[s][1])}))
  if(turn!==serial)return
  reader=next;shown=null
  draw()
}
function draw(){
  if(!reader)return
  const phases=reader.phasesAt(tick),key=JSON.stringify([phases,recipe])
  if(key===shown)return
  shown=key
  const {x,y,w,h}=frame(reader.width,reader.height,recipe.shape,recipe.position)
  const {columns,rows}=fitPicture(w,h)
  if(canvas.width!==columns||canvas.height!==rows){canvas.width=columns;canvas.height=rows}
  ctx.putImageData(new ImageData(reader.view({x,y,w,h,columns,rows,phases,inks:inks()}),columns,rows),0,0)
  $('size').textContent=w+' × '+h+(columns<w?', shown at '+columns+' × '+rows:'')
}
function loop(now){
  if(playing&&reader){
    if(now-last>1000/30){
      tick+=Math.min(now-last,250)*reader.hz/1000
      last=now
      const exact=tick;tick=Math.floor(tick);draw();tick=exact
    }
  }else last=now
  requestAnimationFrame(loop)
}
const redraw=()=>{const exact=tick;tick=Math.floor(tick);draw();tick=exact}
const recipeLink=()=>custom===null?encode(recipe):art&&encode(recipe,{art,name:custom})
function changed(){
  // Browsers limit how often an address may change, so wait for a pause.
  clearTimeout(addressing)
  addressing=setTimeout(()=>{
    const link=recipeLink()
    history.replaceState(null,'',link?'#'+link:location.pathname)
  },200)
  sync();redraw()
}
function sync(){
  $('hue').value=recipe.hue;$('light').value=recipe.light;$('position').value=recipe.position
  groups.forEach(({colour},g)=>{
    const input=$('swatches').children[g]
    input.value=recipe.inks[g]??shift(colour,recipe.hue,recipe.light)
    input.classList.toggle('own',g in recipe.inks)
  })
  recipe.speeds.forEach((s,i)=>{$('speeds').children[i].lastChild.value=s})
  for(const b of $('shapes').children)b.setAttribute('aria-pressed',String(b.value===recipe.shape))
  const {w,h}=frame(reader.width,reader.height,recipe.shape,0)
  $('slide').hidden=w===reader.width&&h===reader.height
}
async function install(next,bytes,names,title=null){
  const opened=await openPaintingFile(await wasm,bytes)
  const packed=title===null?null:pack(await gzipPainting(opened.copyProgram()))
  next.speeds=opened.schedule.map((_,i)=>next.speeds[i]??normal)
  const timed=await openPaintingFile(await wasm,remixProgram(opened.copyProgram(),{speeds:next.speeds.map(s=>speeds[s][1])}))
  // Nothing below waits, so a frame never mixes two paintings.
  clearTimeout(addressing)
  serial++
  reader=null
  art=packed?.length<=ART?packed:null
  custom=title;recipe=next;program=opened.copyProgram()
  // Layers sharing a colour change together. A full first plate covers the
  // background, so they share a swatch too.
  const found=new Map()
  opened.palette.forEach((ink,i)=>{
    const colour=toHex(ink)
    if(!found.has(colour))found.set(colour,{colour,at:[]})
    found.get(colour).at.push(i)
  })
  groups=[...found.values()]
  for(const g of Object.keys(recipe.inks))if(!groups[g])throw Error('This Remix link is damaged.')
  clockNames=opened.schedule.map((_,i)=>names?.clocks[i]?.id??'Clock '+(i+1))
  $('swatches').replaceChildren(...groups.map(({at},g)=>{
    const input=document.createElement('input')
    input.type='color'
    const layers=at.filter(i=>i).map(i=>names?.layers[i-1]?.id??'Layer '+i)
    input.title=layers.slice(0,4).join(', ')+(layers.length>4?' and '+(layers.length-4)+' more':'')
    input.setAttribute('aria-label','Colour of '+input.title)
    input.oninput=()=>{recipe.inks[g]=input.value;changed()}
    return input
  }))
  $('time').hidden=!clockNames.length
  $('speeds').replaceChildren(...clockNames.map((name,i)=>{
    const label=document.createElement('label'),select=document.createElement('select')
    select.replaceChildren(...speeds.map(([title],s)=>new Option(title,s)))
    select.onchange=()=>{recipe.speeds[i]=Number(select.value);changed();attempt(retime)}
    label.append(name[0].toUpperCase()+name.slice(1).replace(/-/g,' '),select)
    return label
  }))
  $('painting').querySelector('[value=""]')?.remove()
  if(custom!==null)$('painting').add(new Option(custom,''))
  $('painting').value=custom===null?recipe.painting:''
  $('share').disabled=custom!==null&&!art
  $('share').title=$('share').disabled?'This painting is too large for a link. Save it instead.':''
  reader=timed;shown=null
  redraw()
  sync()
}
async function builtin(next){
  const [blob,scene]=await Promise.all([fetched(paintings[next.painting][1]).then(r=>r.blob()),scenes[next.painting]()])
  await install(next,await unpackPainting(blob),scene)
}
async function attempt(action){
  say('')
  try{await action()}catch(e){say(e.message)}
}
function download(blob,name){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
const name=()=>(custom===null?recipe.painting:custom.replace(/\.[a-z.]+$/i,'').replace(/[^\w-]+/g,'-')||'painting')+'-remix'

$('painting').replaceChildren(...Object.entries(paintings).map(([id,[title]])=>new Option(title,id)))
$('painting').onchange=()=>attempt(async()=>{await builtin(fresh($('painting').value));changed()})
$('shapes').replaceChildren(...Object.entries(shapes).map(([id,[title]])=>{
  const b=document.createElement('button')
  b.value=id;b.textContent=title
  b.onclick=()=>{recipe.shape=id;changed()}
  return b
}))
for(const id of ['hue','light','position'])$(id).oninput=()=>{recipe[id]=$(id).valueAsNumber;changed()}
$('play').onclick=()=>{playing=!playing;$('play').textContent=playing?'Pause':'Play'}
$('play').textContent=playing?'Pause':'Play'
$('reset').onclick=()=>attempt(async()=>{recipe=fresh(recipe.painting);recipe.speeds=clockNames.map(()=>normal);changed();await retime()})
$('share').onclick=()=>attempt(async()=>{
  const link=location.origin+location.pathname+'#'+recipeLink()
  const long=link.length>2000?' It holds the whole painting in '+link.length.toLocaleString()+' characters, and some chat apps cut links that long.':''
  try{await navigator.clipboard.writeText(link);say('Link copied.'+long)}
  catch{say('Copy this link: '+link)}
})
$('save').onclick=()=>attempt(async()=>{
  const bytes=remixProgram(program,{inks:inks(),speeds:recipe.speeds.map(s=>speeds[s][1]),
    crop:frame(reader.width,reader.height,recipe.shape,recipe.position)})
  download(new Blob([await gzipPainting(bytes)]),name()+'.phasepaint')
})
$('poster').onclick=()=>attempt(async()=>{
  // Whole-number scaling keeps every painted pixel square.
  const k=Math.max(1,Math.floor(2880/Math.max(canvas.width,canvas.height)))
  const sheet=document.createElement('canvas')
  sheet.width=canvas.width*k;sheet.height=canvas.height*k
  const c=sheet.getContext('2d')
  c.imageSmoothingEnabled=false
  c.drawImage(canvas,0,0,sheet.width,sheet.height)
  download(await new Promise(done=>sheet.toBlob(done)),name()+'.png')
})
$('file').onchange=()=>attempt(async()=>{
  const file=$('file').files[0]
  $('file').value=''
  if(file){await install(fresh('last-ferry'),await unpackPainting(file),null,file.name);changed()}
})
async function fromLink(){
  const text=location.hash.slice(1)
  let next=fresh('last-ferry'),problem=''
  if(text)try{next=decode(text)}catch(e){problem=e.message}
  const own=next.own
  try{
    if(own){
      let blob
      try{blob=new Blob([unpack(own.art)])}catch{throw Error('This Remix link is damaged.')}
      delete next.own
      await install(next,await unpackPainting(blob),null,own.name)
    }else await builtin(next)
  }
  catch(e){problem=e.message;await builtin(fresh(own?'last-ferry':next.painting))}
  if(problem)say(problem+' Showing '+(own?'Last Ferry':'the original painting')+' instead.')
}
addEventListener('hashchange',()=>attempt(fromLink))
studio('remix')
await attempt(async()=>{
  const sent=await receive()
  // A small painting goes into the address, so reloading keeps it.
  if(sent){await install(fresh('last-ferry'),await unpackPainting(new Blob([sent.bytes])),null,sent.name);changed()}
})
if(!reader){
  const problem=$('notice').textContent
  await attempt(fromLink)
  if(problem&&!$('notice').textContent)say(problem)
}
requestAnimationFrame(loop)
