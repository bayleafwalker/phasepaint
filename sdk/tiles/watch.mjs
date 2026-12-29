import {get} from './host.mjs'
import {open} from './core.mjs'
import {openTiles,bytes} from './edition.mjs'

const $=q=>document.querySelector(q)
const canvas=$('canvas')
let ctx,view
const scrub=$('input'),play=$('#play'),full=$('#full'),status=$('p')
const motion=matchMedia('(prefers-reduced-motion: reduce)')
let tiles=[]
let sample=0,base=0,raf=0,playing=false,visible=false

function paint(n){
  for(const [i,tile] of tiles.entries()){
    const area=tile.image?tile.renderer.damage(sample,n):{x:0,y:0,width:1280,height:720}
    if(!area)continue
    const data=tile.renderer.draw({sample:n})
    if(tile.image?.data.buffer!==data.buffer||tile.image.data.byteOffset!==data.byteOffset)
      tile.image=new ImageData(new Uint8ClampedArray(data.buffer,data.byteOffset,1280*720*4),1280,720)
    ctx.putImageData(tile.image,i%3*1280,Math.floor(i/3)*720,area.x,area.y,area.width,area.height)
  }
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
  for(const tile of tiles)tile.image=null
  if(tiles.length===9)paint(sample)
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
try{
  view=await openTiles(await get('edition.pt',signal,bytes),{canvas,get,open,signal})
  ;({ctx,tiles}=view)
  canvas.dataset.resident=view.cost.resident
  canvas.dataset.peak=view.cost.peak
  paint(0)
  status.textContent=''
  play.disabled=scrub.disabled=false
  playing=!motion.matches
  sync()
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
