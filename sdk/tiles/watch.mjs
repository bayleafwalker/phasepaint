import {get} from './host.mjs'
import {open} from './core.mjs'
import {openTiles,bytes,edition} from './edition.mjs'

const $=q=>document.querySelector(q)
const canvas=$('canvas')
const backendMode=new URLSearchParams(location.search).get('gpu')
const fit=backendMode==='fit'
const accelerated=fit||backendMode==='resident'
let ctx,view,gpu,layer,createGPU
let display=canvas
const scrub=$('input'),play=$('#play'),full=$('#full'),status=$('p')
const motion=matchMedia('(prefers-reduced-motion: reduce)')
let sample=0,base=0,raf=0,playing=false,visible=false

function draw(n,ctx,{tiles,w,h}){
  for(const [i,tile] of tiles.entries()){
    const area=tile.image?tile.renderer.damage(sample,n):{x:0,y:0,width:w,height:h}
    if(!area)continue
    const data=tile.renderer.draw({sample:n})
    if(tile.image?.data.buffer!==data.buffer||tile.image.data.byteOffset!==data.byteOffset)
      tile.image=new ImageData(new Uint8ClampedArray(data.buffer,data.byteOffset,w*h*4),w,h)
    ctx.putImageData(tile.image,i%3*w,Math.floor(i/3)*h,area.x,area.y,area.width,area.height)
  }
}
function paint(n){
  if(gpu){
    try{gpu.draw({sample:n})}catch{fallback()}
  }
  if(!gpu)draw(n,ctx,view)
  sample=n
  scrub.value=n
  $('output').value='0:'+String(Math.floor(n/60)).padStart(2,'0')
}
function tick(now){
  const n=Math.floor(Math.max(0,now-base)*.06)%3600
  if(n!==sample)paint(n)
  raf=requestAnimationFrame(tick)
}
function sync(){
  cancelAnimationFrame(raf)
  play.textContent=playing?'Pause':'Play'
  if(!playing||document.hidden||!visible)return
  base=performance.now()-sample/.06
  raf=requestAnimationFrame(tick)
}
const observer=new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.target===display){visible=entry.isIntersecting;sync()}
})
observer.observe(canvas)
function show(next){
  if(display===next)return
  observer.unobserve(display)
  display.style.display='none'
  display=next
  display.style.display=''
  observer.observe(display)
}
function fitOutput(){
  // Three equal tiles per axis, each with integral 16:9 dimensions.
  // Reserve enough for cover as well as contain when fullscreen.
  const box=display.getBoundingClientRect()
  const pixels=Math.max(box.width,document.fullscreenElement?box.height*16/9:0)*devicePixelRatio
  const units=Math.min(80,Math.max(1,Math.ceil(pixels/48)))
  return gpu.resize(48*units,27*units)
}
function refit(){
  if(!fit||!gpu||signal.aborted||document.hidden)return
  try{
    if(fitOutput())gpu.draw({sample})
  }catch{fallback();paint(sample)}
}
const sizeObserver=fit?new ResizeObserver(refit):null
function fallback(){
  sizeObserver?.disconnect()
  gpu?.close()
  gpu=null
  if(!canvas.width){
    canvas.width=view.w*3
    canvas.height=view.h*3
  }
  for(const tile of view.tiles)tile.image=null
  show(canvas)
}
function activate(){
  if(!createGPU||signal.aborted||document.fullscreenElement===canvas||gpu)return
  try{
    if(!layer){
      layer=canvas.cloneNode(false)
      layer.style.display='none'
      layer.dataset.backend='resident'
      canvas.after(layer)
      layer.addEventListener('click',framing)
      layer.addEventListener('webglcontextlost',event=>{
        event.preventDefault()
        if(signal.aborted)return
        if(document.fullscreenElement===layer)document.exitFullscreen().catch(()=>{})
        fallback()
        paint(sample)
      })
      layer.addEventListener('webglcontextrestored',activate)
    }
    layer.width=canvas.width
    layer.height=canvas.height
    gpu=createGPU(layer,view.tiles,{compact:true,indexedBase:true,avoidSoftware:true})
    if(fit)fitOutput()
    gpu.draw({sample})
    layer.dataset.geometry=gpu.bytes
    show(layer)
    // The verified ground is owned by the tiles. Rebuild the fallback
    // from those same sources on loss, without retaining its UHD bitmap.
    canvas.width=0
    canvas.height=0
    for(const tile of view.tiles)tile.image=null
    sizeObserver?.observe(layer)
  }catch{
    fallback()
    draw(sample,ctx,view)
  }
}
document.addEventListener('visibilitychange',()=>{refit();sync()})
if(fit)window.addEventListener('resize',refit)
canvas.addEventListener('contextrestored',()=>{
  if(!view||signal.aborted||gpu)return
  for(const tile of view.tiles)tile.image=null
  paint(sample)
})
motion.onchange=()=>{if(motion.matches){playing=false;sync()}}
play.onclick=()=>{playing=!playing;sync()}
scrub.oninput=()=>{playing=false;sync();paint(+scrub.value)}
full.hidden=!document.fullscreenEnabled
full.title='In fullscreen, click the painting or press F to switch between fill and fit'
function framing(){
  if(document.fullscreenElement===display)display.classList.toggle('alternate')
}
canvas.addEventListener('click',framing)
document.addEventListener('keydown',e=>{
  if(!e.repeat&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&e.key.toLowerCase()==='f')framing()
})
document.addEventListener('fullscreenchange',()=>{
  display.classList.remove('alternate')
  refit()
  if(!document.fullscreenElement&&!layer)activate()
})
full.onclick=()=>display.requestFullscreen().catch(()=>{status.textContent='Fullscreen unavailable.'})
const lifetime=new AbortController()
const {signal}=lifetime
window.addEventListener('pagehide',event=>{
  if(event.persisted)return
  lifetime.abort()
  sizeObserver?.disconnect()
  playing=false
  sync()
  gpu?.close()
  view?.close()
})
const progressive=canvas.hasAttribute('data-progressive')
const retry=document.createElement('button')
retry.textContent='Load 4K'
retry.hidden=true
retry.disabled=true
status.after(retry)
let wire,life
async function asset(name,...args){
  if(name==='life.wasm')return life??=await get(name,...args)
  return get(name,...args)
}

function install(next,quality){
  const old=view,stage=next.ctx.canvas
  try{
    // Prove the complete current frame can draw before resizing the visible surface.
    draw(sample,next.ctx,next)
    ctx=canvas.getContext('2d',{alpha:false})
    if(!ctx)throw Error('Canvas unavailable')
    if(stage!==canvas){
      canvas.width=stage.width
      canvas.height=stage.height
      ctx.drawImage(stage,0,0)
      stage.width=0
      next.ctx=ctx
    }
  }catch(error){
    next.close()
    if(old){
      canvas.width=old.w*3
      canvas.height=old.h*3
      for(const tile of old.tiles)tile.image=null
      paint(sample)
    }
    throw error
  }
  view=next
  canvas.dataset.resident=next.cost.resident
  canvas.dataset.peak=next.cost.peak
  canvas.dataset.quality=quality
  old?.close()
  status.textContent=''
  if(play.disabled){
    play.disabled=scrub.disabled=false
    playing=!motion.matches
    sync()
  }
}

async function upgrade(){
  retry.hidden=retry.disabled=true
  if(view)status.textContent='Loading 4K…'
  try{
    // Never paint a partial ground or a mix of neighbouring editions.
    const stage=view?new OffscreenCanvas(3840,2160):canvas
    if(accelerated&&stage===canvas)canvas.getContext('2d',{alpha:false,willReadFrequently:true})
    const next=await openTiles(wire,{canvas:stage,get:asset,open,signal})
    if(signal.aborted){next.close();return}
    let backend
    if(accelerated){
      try{backend=(await import('./resident.mjs')).resident}catch{}
      if(signal.aborted){next.close();return}
    }
    install(next,'uhd')
    createGPU=backend
    activate()
  }catch(e){
    if(signal.aborted)return
    if(!view)throw e
    status.textContent='The moving picture is still available. '+e.message
    retry.hidden=retry.disabled=false
  }
}
retry.onclick=()=>upgrade()
try{
  wire=await get('edition.pt',signal,bytes)
  if(edition(wire).ground!==canvas.hasAttribute('data-ground'))throw Error('Different print edition')
  if(progressive){
    try{
      const {openBase,baseLimit}=await import('./base.mjs')
      const data=await get('base.pb',signal,baseLimit)
      const next=await openBase(data,wire,{get:asset,open,signal})
      if(signal.aborted)next.close()
      else install(next,'base')
    }catch(error){
      signal.throwIfAborted()
      status.textContent='Opening 4K directly. '+error.message
    }
  }
  if(view&&(navigator.connection?.saveData||canvas.clientWidth*devicePixelRatio<=canvas.width)){
    retry.hidden=retry.disabled=false
  }else if(!signal.aborted)await upgrade()
}catch(e){
  gpu?.close()
  view?.close()
  if(!signal.aborted){
    ctx=canvas.getContext('2d',{alpha:false})
    ctx.clearRect(0,0,canvas.width,canvas.height)
    const poster=new Image()
    poster.onload=()=>ctx.drawImage(poster,0,0,canvas.width,canvas.height)
    poster.src="poster.webp"
    status.textContent='Showing the still image. '+e.message
  }
}
