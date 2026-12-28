import {player,weatherFor,width,height} from './bank.mjs'
const $=id=>document.getElementById(id)
const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d',{alpha:false})
const wasm=fetch('bank.wasm').then(r=>r.arrayBuffer())
let active,image,request=0,minute=1035,day=0,ms=0,last,holding=false
let playing=!matchMedia('(prefers-reduced-motion: reduce)').matches
function paint(){
  if(!active)return
  const sky=$('sky').value==='daily'?weatherFor(day):$('sky').value
  active.draw(minute,Math.floor(ms),sky,$('water').value,$('clock').value)
  ctx.putImageData(image,0,0)
  $('time').textContent=[Math.floor(minute/60),Math.floor(minute%60)].map(n=>String(n).padStart(2,'0')).join(':')
  $('hour').value=Math.floor(minute)
  const status='Blood · '+width+' × '+height+' · day '+(day+1)+' · '+sky
  if($('report').textContent!==status)$('report').textContent=status
}
async function load(){
  const id=++request
  active=null
  $('report').textContent='Loading…'
  try{
    const response=await fetch($('method').value+'orchard.day.gz')
    if(!response.ok)throw Error('Missing palette')
    const stream=response.body.pipeThrough(new DecompressionStream('gzip'))
    const next=await player(await wasm,new Uint8Array(await new Response(stream).arrayBuffer()))
    if(id!==request)return
    active=next
    image=new ImageData(new Uint8ClampedArray(active.pixels.buffer,active.pixels.byteOffset,width*height*4),width)
    paint()
  }catch(e){if(id===request)$('report').textContent=e.message}
}
function toggle(){last=undefined;$('play').textContent=playing?'Pause':'Play'}
$('play').onclick=()=>{playing=!playing;toggle()}
function hold(value){
  holding=value
  $('hold').textContent=value?'Release daylight':'Hold daylight'
  $('hold').setAttribute('aria-pressed',String(value))
}
$('hold').onclick=()=>hold(!holding)
$('hour').oninput=e=>{hold(true);minute=Number(e.target.value);paint()}
$('next').onclick=()=>{day++;$('sky').value='daily';paint()}
$('method').onchange=load
for(const id of ['water','sky','clock'])$(id).onchange=paint
$('zoom').onclick=()=>{
  const area=document.querySelector('main')
  const close=area.classList.toggle('close')
  $('zoom').textContent=close?'Fit painting':'Inspect 3×'
  area.scrollLeft=(area.scrollWidth-area.clientWidth)/2
}
function frame(now){
  if(playing&&active&&!document.hidden){
    const dt=now-(last??now)
    ms+=dt
    if(!holding){
      minute+=dt*.012
      day+=Math.floor(minute/1440);minute%=1440
    }
    paint()
  }
  last=now
  requestAnimationFrame(frame)
}
document.onvisibilitychange=()=>{last=undefined}
toggle();load();requestAnimationFrame(frame)
