import {get} from './host.mjs'
import {open} from './core.mjs'
import {openTiles,bytes,edition} from './edition.mjs'

const $=q=>document.querySelector(q)
const canvas=$('canvas')
let ctx,view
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
  draw(n,ctx,view)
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
new IntersectionObserver(([e])=>{visible=e.isIntersecting;sync()}).observe(canvas)
document.addEventListener('visibilitychange',sync)
canvas.addEventListener('contextrestored',()=>{
  if(!view||signal.aborted)return
  for(const tile of view.tiles)tile.image=null
  paint(sample)
})
motion.onchange=()=>{if(motion.matches){playing=false;sync()}}
play.onclick=()=>{playing=!playing;sync()}
scrub.oninput=()=>{playing=false;sync();paint(+scrub.value)}
full.hidden=!document.fullscreenEnabled
full.title='In fullscreen, click the painting or press F to switch between fill and fit'
function framing(){
  if(document.fullscreenElement===canvas)canvas.classList.toggle('alternate')
}
canvas.addEventListener('click',framing)
document.addEventListener('keydown',e=>{
  if(!e.repeat&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&e.key.toLowerCase()==='f')framing()
})
document.addEventListener('fullscreenchange',()=>canvas.classList.remove('alternate'))
full.onclick=()=>canvas.requestFullscreen().catch(()=>{status.textContent='Fullscreen unavailable.'})
const lifetime=new AbortController()
const {signal}=lifetime
window.addEventListener('pagehide',event=>{
  if(event.persisted)return
  lifetime.abort()
  playing=false
  sync()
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
    const next=await openTiles(wire,{canvas:stage,get:asset,open,signal})
    if(signal.aborted){next.close();return}
    install(next,'uhd')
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
