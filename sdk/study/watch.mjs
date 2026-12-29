import {load} from './host.mjs'
import {view} from './score.mjs'
const canvas=document.querySelector('canvas'),out=document.querySelector('output')
const slider=document.querySelector('input'),play=document.querySelector('button')
const motion=matchMedia('(prefers-reduced-motion: reduce)')
const query=new URLSearchParams(location.search)
let previous=-1,elapsed=0,start=null,paused=motion.matches||query.has('still')
let timer,raf,renderer,visible=false
function resize(){
  const unit=Math.max(1,Math.min(80,Math.round(canvas.clientWidth*devicePixelRatio/43)))
  if(canvas.width!==unit*43||canvas.height!==unit*18){
    canvas.width=unit*43;canvas.height=unit*18;previous=-1
  }
}
function draw(){
  if(!visible||document.hidden||!renderer)return
  const now=performance.now()
  if(start!==null)elapsed+=now-start
  start=paused?null:now
  const frame=Math.floor(elapsed*.012)%1440
  if(frame!==previous){
    const [sample,x,y,width,height,dusk]=view(frame*20)
    renderer.draw({sample,viewport:{x,y,width,height},dusk})
    slider.value=frame
    out.textContent=Math.floor(frame/720)+':'+String(Math.floor(frame/12)%60).padStart(2,'0')+' / 2:00'
    if(previous<0)performance.mark('first-draw')
    else if(!performance.getEntriesByName('motion').length)performance.mark('motion')
    previous=frame
  }
  if(!paused)timer=setTimeout(()=>{raf=requestAnimationFrame(draw)},Math.max(1,1000/12-elapsed%(1000/12)-6))
}
function sync(){
  clearTimeout(timer);cancelAnimationFrame(raf)
  start=null
  play.textContent=paused?'Play':'Pause'
  draw()
}
async function run(){
  const scene=await load('mail.pp')
  resize()
  renderer=await scene.createRenderer({canvas})
  play.disabled=false
  play.onclick=()=>{paused=!paused;sync()}
  slider.oninput=()=>{elapsed=Number(slider.value)*1000/12+.001;sync()}
  new ResizeObserver(()=>{resize();sync()}).observe(canvas)
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync()}).observe(canvas)
  document.addEventListener('visibilitychange',sync)
  motion.onchange=()=>{if(motion.matches){paused=true;sync()}}
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();renderer=null;play.disabled=true;sync();out.textContent='Restoring…'
  })
  canvas.addEventListener('webglcontextrestored',async()=>{
    renderer=await scene.createRenderer({canvas});previous=-1;play.disabled=false;sync()
  })
  sync()
}
run().catch(error=>{out.textContent=error.message})
