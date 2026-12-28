import {advance,initial,demo,visitor,encode,decode} from './driver.mjs'
import {paint,W,H} from './paint.mjs'
import {blood} from './blood.mjs'

const $=id=>document.getElementById(id)
const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d')
const video=document.querySelector('video'),root=document.documentElement
const query=new URLSearchParams(location.search)
let p=initial(),manual={},automatic=query.get('demo')!=='0',paused=false
if(!automatic){
  for(const k of ['voice','smile','mood'])manual[k]=Math.max(0,Math.min(1,Number(query.get(k))||0))
  p.mood=p.target=manual.mood
}
let cycle,recording=false,frames=[],playhead=-1,elapsed=0
let mic,request=0,localURL
const notice=s=>$('status').textContent=s
blood().then(fn=>{cycle=fn;canvas.dataset.engine=fn?'Blood':'JS';draw()})
function capture(){return root.classList.contains('capture')}
function draw(){
  const overlay=capture()||$('back').value!=='scene'
  const pixels=paint(p,{overlay,water:$('water').checked,effects:$('fx').checked,cycle})
  ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer),W,H),0,0)
}
$('scale').value=query.get('scale')??1
$('water').checked=query.get('water')!=='0'
$('fx').checked=query.get('fx')!=='0'
$('anchor').value=query.get('anchor')||'center'
if(!$('anchor').value)$('anchor').value='center'
function configure(){
  const mode=$('back').value,anchor=$('anchor').value
  $('stage').style.background=mode==='light'?'#fffae9':'#161821'
  const showVideo=mode==='video'&&!capture()
  video.hidden=$('video').hidden=!showVideo
  if(!showVideo)video.pause()
  else if(localURL)video.play().catch(()=>notice('Video unavailable. Choose a playable file.'))
  const cut=capture()||mode!=='scene'
  const height=cut?($('water').checked?254:228):H
  if(canvas.height!==height)canvas.height=height
  canvas.style.setProperty('--size',cut?$('scale').value:1)
  canvas.style.setProperty('--origin',anchor==='center'?'center':'bottom '+(anchor==='bottom'?'center':anchor))
  canvas.style.objectPosition=canvas.style.getPropertyValue('--origin')
  link()
  draw()
}
function link(){
  $('open').href='?'+new URLSearchParams({overlay:1,scale:$('scale').value,anchor:$('anchor').value,
    ...(!automatic?{mood:manual.mood??0,voice:manual.voice??0,smile:manual.smile??0}:{}),
    fx:+$('fx').checked,water:+$('water').checked,demo:+automatic})
}
for(const id of ['back','anchor','scale','water','fx'])$(id).oninput=configure
$('video').onchange=()=>{
  const file=$('video').files[0]
  if(!file)return
  if(localURL)URL.revokeObjectURL(localURL)
  video.src=localURL=URL.createObjectURL(file)
  configure()
}
function run(on){
  paused=!on
  $('pause').textContent=paused?'Resume':'Pause'
}
function takeOver(){
  if(automatic||playhead>=0){
    automatic=false;playhead=-1
    manual={mood:p.mood,voice:0,smile:0}
    $('demo').setAttribute('aria-pressed','false')
    notice('Manual · Hold S to smile or press L to shed leaves.')
    configure()
  }
  run(true)
}
$('demo').onclick=()=>{
  if(automatic){takeOver();return}
  stopMic()
  automatic=true;playhead=-1;manual={}
  $('demo').setAttribute('aria-pressed','true')
  run(true);configure();notice('Demo playing · Adjust any signal to take over.')
}
$('pause').onclick=()=>run(paused)
for(const key of ['voice','smile','mood'])$(key).oninput=e=>{takeOver();manual[key]=+e.target.value;link()}
$('shock').onclick=()=>{takeOver();manual.shock=true}
$('call').onclick=()=>{takeOver();manual.bird=visitor($('name').value.trim()||'Reed')}
$('name').onkeydown=e=>{if(e.key==='Enter')$('call').click()}
function drag(e){
  const r=canvas.getBoundingClientRect()
  manual.yaw=(e.clientX-r.left)*2/r.width-1
  manual.tilt=(e.clientY-r.top)*2/r.height-1
}
canvas.onpointerdown=e=>{takeOver();canvas.setPointerCapture(e.pointerId);drag(e)}
canvas.onpointermove=e=>{if(canvas.hasPointerCapture(e.pointerId))drag(e)}
canvas.onlostpointercapture=()=>{manual.yaw=manual.tilt=0}
const held=new Set()
window.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.altKey||e.metaKey||e.repeat)return
  if(e.code==='KeyH'&&e.target!==$('name')){
    root.classList.toggle('capture');configure();return
  }
  if(e.target!==canvas&&e.target!==document.body)return
  if(['Space','KeyS','KeyL','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)){
    e.preventDefault();takeOver();held.add(e.code)
    if(e.code==='KeyL')manual.shock=true
  }
})
window.addEventListener('keyup',e=>held.delete(e.code))
window.addEventListener('blur',()=>held.clear())
// Same-document adapters can submit normalized values. No messaging or network listener.
window.treeSignal=input=>{
  if(!input||typeof input!=='object')return
  takeOver()
  for(const key of ['voice','smile','yaw','tilt','mood'])if(Number.isFinite(input[key]))manual[key]=input[key]
  if(input.shock===true)manual.shock=true
  if(typeof input.visitor==='string')manual.bird=visitor(input.visitor.slice(0,60))
}
function stopMic(){
  request++
  if(mic){
    mic.stream.getTracks().forEach(t=>t.stop())
    mic.context.close()
    mic=null
  }
  $('mic').textContent='Use mic'
}
$('mic').onclick=async()=>{
  if(mic||$('mic').textContent==='Cancel'){stopMic();notice('Mic off.');return}
  const ticket=++request
  $('mic').textContent='Cancel'
  let stream,context
  try{
    stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false})
    if(ticket!==request){stream.getTracks().forEach(t=>t.stop());return}
    context=new AudioContext()
    const analyser=context.createAnalyser()
    analyser.fftSize=512
    context.createMediaStreamSource(stream).connect(analyser)
    mic={context,stream,analyser,data:new Float32Array(analyser.fftSize)}
    stream.getAudioTracks()[0].onended=()=>{if(ticket===request){stopMic();notice('Mic disconnected.')}}
    await context.resume()
    if(ticket!==request)return
    takeOver();$('mic').textContent='Stop mic';notice('Mic live · Levels stay on this page.')
  }catch{
    stream?.getTracks().forEach(t=>t.stop())
    if(context&&context!==mic?.context&&context.state!=='closed')context.close()
    if(ticket===request){stopMic();notice('Mic unavailable. Use Space or the voice slider.')}
  }
}
window.addEventListener('pagehide',stopMic)
function input(){
  if(automatic)return demo(p.time)
  const signals={...manual}
  if(mic){
    mic.analyser.getFloatTimeDomainData(mic.data)
    signals.voice=Math.sqrt(mic.data.reduce((x,y)=>x+y*y,0)/mic.data.length)*7
  }
  if(held.has('Space'))signals.voice=1
  if(held.has('KeyS'))signals.smile=1
  if(held.has('ArrowLeft'))signals.yaw=-1
  if(held.has('ArrowRight'))signals.yaw=1
  if(held.has('ArrowUp'))signals.tilt=-1
  if(held.has('ArrowDown'))signals.tilt=1
  manual.shock=false
  return signals
}
function record(on){
  recording=on
  if(on){playhead=-1;frames=[];run(true)}
  $('record').textContent=on?'Stop log':'Record phases'
  notice(on?'Recording numeric phases locally.':frames.length+' frames in memory.')
}
$('record').onclick=()=>record(!recording)
$('replay').onclick=()=>{
  if(!frames.length){notice('Record or load a phase log first.');return}
  stopMic();takeOver();record(false);playhead=0;elapsed=null
  notice('Replaying '+frames.length+' frames.')
}
$('save').onclick=()=>{
  if(!frames.length){notice('No log yet.');return}
  const a=document.createElement('a')
  const url=a.href=URL.createObjectURL(new Blob([encode(frames)],{type:'application/json'}))
  a.download='willow.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
$('load').onchange=async()=>{
  const file=$('load').files[0]
  if(!file)return
  try{
    if(file.size>10_000_000)throw Error()
    frames=decode(await file.text())
    $('replay').click()
  }catch{notice('Invalid or oversized phase log.')}
}
let last
function tick(now){
  const dt=Math.min(.1,(now-(last??now))/1000)
  last=now
  if(!paused){
    const replaying=playhead>=0
    if(replaying){
      elapsed=elapsed===null?0:elapsed+dt
      while(playhead+1<frames.length&&frames[playhead+1].time-frames[0].time<=elapsed)playhead++
      p=frames[playhead]
      if(playhead===frames.length-1){playhead=-1;run(false);notice('Replay complete.')}
    }else p=advance(p,input(),dt)
    if(recording){
      frames.push(p)
      if(frames.length===18000)record(false)
    }
    for(const key of ['voice','smile','mood']){
      if(document.activeElement!==$(key))$(key).value=automatic||replaying?
        (key==='smile'?p.bloom:p[key]):manual[key]??0
    }
    draw()
  }
  requestAnimationFrame(tick)
}
if(!automatic){$('demo').setAttribute('aria-pressed','false');notice('Manual · Waiting for signals.')}
configure()
requestAnimationFrame(tick)
