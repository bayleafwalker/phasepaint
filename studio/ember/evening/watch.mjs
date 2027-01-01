import {moments} from './bindings/panel.mjs'
import {fireplace} from './bindings/revisions.mjs'
import {hearth,end} from './player.mjs'
const $=q=>document.querySelector(q)
const play=$('#play'),range=$('#seek'),status=$('p'),canvas=$('canvas'),full=$('#full')
const ctx=canvas.getContext('2d',{alpha:false})
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const lifetime=new AbortController()
// Older browsers, including Chrome 123, cannot iterate a ReadableStream directly.
async function* chunksOf(stream){
  const reader=stream.getReader()
  try{
    for(;;){
      const {done,value}=await reader.read()
      if(done)return
      yield value
    }
  }finally{await reader.cancel()}
}
async function load(path,limit){
  const response=await fetch(path,{signal:lifetime.signal})
  if(!response.ok)throw Error('Missing '+path)
  let length=0
  const parts=[]
  for await(const part of chunksOf(response.body)){
    length+=part.length
    if(length>limit)throw Error('Oversized '+path)
    parts.push(part)
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer())
}
let player,image,sample=-1,playing=false,visible=false,raf,timer,origin
const hold=$('#hold'),age=$('#age')
const grades=['drop','ember','glow','sparks']
const local=$('#local'),logs=$('#logs'),billets=$('#billets')
const logNames=['Left rear','Right','Front diagonal']
const defaults=()=>logNames.map(()=>({drop:100,ember:100,glow:100}))
let logValues=defaults()
function buildLogs(){
  for(const [index,name] of logNames.entries()){
    const group=document.createElement('fieldset')
    const legend=document.createElement('legend')
    legend.textContent=name
    group.append(legend)
    for(const [key,title] of [['drop','Fall'],['ember','Embers'],['glow','Reflected light']]){
      const label=document.createElement('label')
      const slider=document.createElement('input')
      slider.type='range'
      slider.id='log-'+(index+1)+'-'+key
      slider.setAttribute('aria-label',name+' · '+title)
      slider.oninput=()=>{
        const changed=logValues.map((entry,i)=>i===index?{...entry,[key]:slider.valueAsNumber}:entry)
        edit({...controls,logs:changed})
      }
      label.append(title,slider,document.createElement('span'))
      group.append(label)
    }
    logs.append(group)
  }
  billets.hidden=false
}
let controls={},lastAge=-1
function stamp(t){
  return [Math.floor(t/3600),String(Math.floor(t/60)%60).padStart(2,'0'),String(t%60).padStart(2,'0')].join(':')
}
function paint(n,force=false){
  if(force||n!==sample){
    const time=Math.floor(n/60),seconds=controls.age??time
    if(force||seconds<6600||lastAge!==seconds){
      const data=player.draw(n,controls)
      image??=new ImageData(data,3840,2160)
      if(player.damage)ctx.putImageData(image,0,0,...player.damage)
      else ctx.putImageData(image,0,0)
    }
    sample=n
    range.value=String(n)
    if(force||seconds!==lastAge){
      age.value=String(seconds)
      age.nextElementSibling.textContent=stamp(seconds)
      age.setAttribute('aria-valuetext',stamp(seconds))
    }
    lastAge=seconds
    $('output').value=stamp(time)
    range.setAttribute('aria-valuetext',stamp(time))
  }
}
function settings(next){
  controls=next
  hold.checked=controls.age!=null
  local.checked=!!next.logs
  logs.hidden=!local.checked
  if(next.logs){
    logValues=next.logs
    for(const [i,entry] of logValues.entries()){
      for(const [key,value] of Object.entries(entry)){
        const slider=$('#log-'+(i+1)+'-'+key)
        slider.value=value
        slider.nextElementSibling.textContent=value+'%'
        slider.setAttribute('aria-valuetext',value+'%')
      }
    }
  }
  for(const key of grades){
    const el=$('#'+key)
    el.value=controls[key]??100
    el.nextElementSibling.textContent=el.value
  }
}
function edit(next){
  settings(next)
  paint(sample,true)
  sync()
}
hold.onchange=()=>edit({...controls,age:hold.checked?lastAge:null})
age.oninput=()=>edit({...controls,age:+age.value})
for(const key of grades)$('#'+key).oninput=e=>edit({...controls,[key]:+e.target.value})
local.onchange=()=>{
  const next={...controls}
  if(local.checked)next.logs=logValues
  else delete next.logs
  edit(next)
}
$('#reset').onclick=()=>{
  logValues=defaults()
  edit({})
}
$('#save').onclick=()=>{
  playing=false
  sync()
  history.replaceState(null,'',location.pathname+player.bookmark(sample,controls))
  status.textContent='Moment saved in the address bar. Copy the link to reopen it.'
}
function restore(){
  playing=false
  try{
    const saved=player.restore(location.hash.startsWith('#named1.')?
      fireplace(player,location.hash).compact:location.hash)
    if(saved.controls.logs&&!player.hasLogs)throw Error('Missing timber map')
    logValues=defaults()
    settings(saved.controls)
    paint(saved.sample,true)
    $('details').open=true
    status.textContent='Saved moment restored.'
  }catch{
    if(sample<0)paint(0,true)
    status.textContent='Cannot restore this bookmark. Check the edition and control values.'
  }
  sync()
}
function tick(){
  if(!playing||document.hidden||!visible)return
  const elapsed=(performance.now()-origin)*.06
  paint(Math.min(end,Math.max(0,Math.floor(elapsed))))
  if(sample===end){playing=false;sync();return}
  if(lastAge>=6600){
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
  if(playing&&canvas.getBoundingClientRect().bottom<=0)canvas.scrollIntoView({block:'center'})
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
  const [wasm,edition,fuel,owners]=await Promise.all([
    load('coal.wasm',1048576),load('edition.pt',128),load('fuel.fc.gz',3145728),
    load('owners.gz',1048576).catch(()=>undefined)
  ])
  const readPlate=i=>load(i+'.pp',36*1048576)
  try{
    player=await hearth(wasm,edition,fuel,readPlate,owners)
  }catch(error){
    if(!owners||lifetime.signal.aborted||!error.message?.startsWith('Owner'))throw error
    player=await hearth(wasm,edition,fuel,readPlate)
  }
  if(player.hasLogs)buildLogs()
  moments({upgrade:player.hasLogs,capture:()=>{playing=false;sync();return player.bookmark(sample,controls)},
    convert:(text,upgrade)=>fireplace(player,text,upgrade),
    apply:({named})=>{history.replaceState(null,'',named);restore()}})
  const requested=new URLSearchParams(location.search).get('sample')
  const start=requested&&/^\d+$/.test(requested)&&+requested<=end?+requested:0
  if(location.hash)restore()
  else paint(start)
  addEventListener('hashchange',restore)
  for(const control of document.querySelectorAll('[disabled]'))control.disabled=false
  if(!location.hash)status.textContent=player.hasLogs?'Three hours in real time. Choose any moment to pause there.':
    'Original edition. Individual log controls are unavailable.'
  playing=!location.hash&&!reduced.matches&&requested===null
  sync()
}catch(e){
  if(!lifetime.signal.aborted)status.textContent='Showing the still picture. '+e.message
}
