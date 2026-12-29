import {hearth,end} from './player.mjs'
const $=q=>document.querySelector(q)
const play=$('#play'),range=$('input'),status=$('p'),canvas=$('canvas'),full=$('#full')
const ctx=canvas.getContext('2d',{alpha:false})
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const lifetime=new AbortController()
async function load(path,limit){
  const response=await fetch(path,{signal:lifetime.signal})
  if(!response.ok)throw Error('Missing '+path)
  let length=0
  const parts=[]
  for await(const part of response.body){
    length+=part.length
    if(length>limit)throw Error('Oversized '+path)
    parts.push(part)
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer())
}
let player,image,sample=-1,playing=false,visible=false,raf,timer,origin
function paint(n,force=false){
  if(force||n!==sample){
    if(force||n<396000||Math.floor(sample/60)!==Math.floor(n/60)){
      const data=player.draw(n)
      image??=new ImageData(data,3840,2160)
      ctx.putImageData(image,0,0)
    }
    sample=n
    range.value=String(n)
    const time=Math.floor(n/60)
    const stamp=[Math.floor(time/3600),String(Math.floor(time/60)%60).padStart(2,'0'),String(time%60).padStart(2,'0')].join(':')
    $('output').value=stamp
    range.setAttribute('aria-valuetext',stamp)
  }
}
function tick(){
  if(!playing||document.hidden||!visible)return
  const elapsed=(performance.now()-origin)*.06
  paint(Math.min(end,Math.max(0,Math.floor(elapsed))))
  if(sample===end){playing=false;sync();return}
  if(sample>=396000){
    const next=(Math.floor(sample/60)+1)*60
    timer=setTimeout(()=>{raf=requestAnimationFrame(tick)},Math.max(1,(next-elapsed)/.06))
  }else raf=requestAnimationFrame(tick)
}
function sync(){
  cancelAnimationFrame(raf)
  clearTimeout(timer)
  play.textContent=playing?'Pause':sample===end?'Replay':'Play'
  if(playing&&!document.hidden&&visible){
    origin=performance.now()-sample/.06
    raf=requestAnimationFrame(tick)
  }
}
function seek(n){
  playing=false
  paint(n)
  sync()
}
range.oninput=()=>seek(+range.value)
for(const button of document.querySelectorAll('[data-time]'))button.onclick=()=>seek(+button.dataset.time*60)
play.onclick=()=>{
  if(sample===end)paint(0)
  playing=!playing
  sync()
}
full.hidden=!document.fullscreenEnabled
full.onclick=()=>canvas.requestFullscreen().catch(()=>{status.textContent='Fullscreen unavailable.'})
document.addEventListener('visibilitychange',sync)
new IntersectionObserver(([e])=>{visible=e.isIntersecting;sync()}).observe(canvas)
canvas.addEventListener('contextrestored',()=>{if(player)paint(sample,true)})
reduced.onchange=()=>{if(reduced.matches){playing=false;sync()}}
window.addEventListener('pagehide',e=>{
  if(!e.persisted){lifetime.abort();playing=false;sync()}
})
try{
  const args=await Promise.all([load('coal.wasm',1048576),load('edition.pt',128),load('fuel.fc.gz',3145728)])
  player=await hearth(...args,i=>load(i+'.pp',36*1048576))
  const requested=new URLSearchParams(location.search).get('sample')
  const start=requested&&/^\d+$/.test(requested)&&+requested<=end?+requested:0
  paint(start)
  for(const control of document.querySelectorAll('[disabled]'))control.disabled=false
  status.textContent='Three hours in real time. Choose any moment to pause there.'
  playing=!reduced.matches&&requested===null
  sync()
}catch(e){
  if(!lifetime.signal.aborted)status.textContent='Showing the still picture. '+e.message
}
