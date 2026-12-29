import {openHistory} from './history.mjs'
import {advance,initial,demo,visitor,encode,decode,validate} from './driver.mjs'
import {paint,W,H} from './paint.mjs'
import {blood} from './blood.mjs'

const $=id=>document.getElementById(id)
const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d')
const video=document.querySelector('video'),root=document.documentElement
const query=new URLSearchParams(location.search)
const room=new URLSearchParams(location.hash.slice(1)).get('follow')
const follower=query.has('overlay')&&/^[0-9a-f]{32}$/.test(room)
let channel
let p=initial(),manual={},automatic=!follower&&query.get('demo')!=='0',paused=false
if(!automatic){
  for(const k of ['voice','smile','mood'])manual[k]=Math.max(0,Math.min(1,Number(query.get(k))||0))
  p.mood=p.target=manual.mood
}
let cycle,recording=false,frames=[],playhead=-1,elapsed=0
let sources={},mic,request=0,localURL
const notice=s=>$('status').textContent=s
blood().then(fn=>{cycle=fn;canvas.dataset.engine=fn?'Blood':'JS';draw()})
function capture(){return root.classList.contains('capture')}
function draw(){
  if(channel&&!follower)send()
  const overlay=capture()||$('back').value!=='scene'
  const pixels=paint(p,{overlay,water:$('water').checked,effects:$('fx').checked,cycle})
  ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer),W,H),0,0)
}
$('scale').value=query.get('scale')??1
$('water').checked=query.get('water')!=='0'
$('fx').checked=query.get('fx')!=='0'
$('anchor').value=query.get('anchor')||'center'
if(!$('anchor').value)$('anchor').value='center'
// An opt-in local pairing sends only validated numeric poses and layout.
const anchors=['center','left','right','bottom']
function send(){
  channel.postMessage({phase:p,scale:+$('scale').value,anchor:anchors.indexOf($('anchor').value),
    water:+$('water').checked,fx:+$('fx').checked})
}
function disconnect(){
  channel?.close()
  channel=null
  $('follow').hidden=true
  $('follow').removeAttribute('href')
  $('link').textContent='Link a second tab'
}
$('link').onclick=()=>{
  if(channel){disconnect();notice('Link stopped. The other tab holds its last frame.');return}
  try{
    const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
    channel=new BroadcastChannel('treetuber-'+id)
    channel.onmessage=e=>{if(e.data==='ready')send()}
    $('link').textContent='Stop link'
    $('follow').href='?overlay=1#follow='+id
    $('follow').hidden=false
    notice('Open the linked view in the same browser. Keep this window visible.')
  }catch{disconnect();notice('Pairing unavailable. Press H for capture here.')}
}
function listen(){
  try{
    channel=new BroadcastChannel('treetuber-'+room)
    let pending=false,layoutChanged=false
    channel.onmessage=({data})=>{
      if(!validate(data?.phase)||!Number.isFinite(data.scale)||data.scale<.25||data.scale>1||
        !Number.isInteger(data.anchor)||!anchors[data.anchor]||![0,1].includes(data.water)||![0,1].includes(data.fx))return
      p=data.phase
      const changed=+$('scale').value!==data.scale||$('anchor').value!==anchors[data.anchor]||
        +$('water').checked!==data.water||+$('fx').checked!==data.fx
      if(changed){
        $('scale').value=data.scale
        $('anchor').value=anchors[data.anchor]
        $('water').checked=!!data.water
        $('fx').checked=!!data.fx
        layoutChanged=true
      }
      if(pending)return
      pending=true
      requestAnimationFrame(()=>{
        pending=false
        if(layoutChanged)configure()
        else draw()
        layoutChanged=false
      })
    }
    channel.postMessage('ready')
  }catch{console.warn('Linked view unavailable')}
}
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
  if(paused)monitor()
}
function takeOver(){
  if(automatic||playhead>=0){
    automatic=false;playhead=-1
    manual={mood:p.target,voice:0,smile:p.held>0?1:0,yaw:p.yaw,tilt:p.tilt}
    sources={}
    $('demo').setAttribute('aria-pressed','false')
    notice('Manual · Hold S to bloom or press L for surprise.')
    link()
  }
  run(true)
}
$('demo').onclick=()=>{
  stopMic()
  if(automatic){takeOver();return}
  automatic=true;playhead=-1;manual={}
  $('demo').setAttribute('aria-pressed','true')
  run(true);configure();notice('Demo playing · Adjust any signal to take over.')
}
$('pause').onclick=()=>run(paused)
for(const key of ['voice','smile','mood','yaw','tilt'])$(key).oninput=e=>{
  takeOver()
  if(key==='voice')stopMic()
  manual[key]=+e.target.value
  sources[key]='Slider'
  link()
}
$('center').onclick=()=>{
  takeOver();sources.yaw=sources.tilt='Manual';manual.yaw=manual.tilt=0
  $('yaw').value=$('tilt').value=0
  notice('Tracking centered · drag, arrows or sliders remain available.')
}
$('shock').onclick=()=>{takeOver();manual.shock=true}
$('call').onclick=()=>{takeOver();manual.bird=visitor($('name').value.trim()||'Reed')}
$('name').onkeydown=e=>{if(e.key==='Enter')$('call').click()}
function drag(e){
  const r=canvas.getBoundingClientRect()
  const fit=Math.min(r.width/canvas.width,r.height/canvas.height)
  const w=fit*canvas.width,h=fit*canvas.height
  const anchor=capture()||$('back').value!=='scene'?$('anchor').value:'center'
  const x=r.left+(r.width-w)*(anchor==='left'?0:anchor==='right'?1:.5)
  const y=r.top+(r.height-h)*(anchor==='center'?.5:1)
  sources.yaw=sources.tilt='Drag'
  manual.yaw=(e.clientX-x)*2/w-1
  manual.tilt=(e.clientY-y)*2/h-1
}
canvas.onpointerdown=e=>{if(follower)return;takeOver();canvas.setPointerCapture(e.pointerId);drag(e)}
canvas.onpointermove=e=>{if(canvas.hasPointerCapture(e.pointerId))drag(e)}
canvas.onlostpointercapture=()=>{sources.yaw=sources.tilt='Manual';manual.yaw=manual.tilt=0}
const held=new Set()
window.addEventListener('keydown',e=>{
  if(follower||e.ctrlKey||e.altKey||e.metaKey||e.repeat)return
  if(e.code==='Escape'){release();return}
  if(e.code==='KeyH'&&e.target!==$('name')){
    root.classList.toggle('capture');configure();canvas.focus();return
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
  if(follower||paused||playhead>=0||!input||typeof input!=='object')return
  const keys=['voice','smile','mood','yaw','tilt'].filter(k=>Number.isFinite(input[k]))
  if(!keys.length&&input.shock!==true&&typeof input.visitor!=='string')return
  takeOver()
  for(const key of keys)sources[key]='Adapter'
  for(const key of ['voice','smile','mood'])if(Number.isFinite(input[key]))manual[key]=Math.max(0,Math.min(1,input[key]))
  for(const key of ['yaw','tilt'])if(Number.isFinite(input[key]))manual[key]=Math.max(-1,Math.min(1,input[key]))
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
  $('mic').setAttribute('aria-pressed','false')
  $('device').textContent='Mic off · No camera'
}
$('mic').onclick=async()=>{
  if(mic||$('mic').textContent==='Cancel'){stopMic();notice('Mic off.');return}
  const ticket=++request
  $('mic').textContent='Cancel'
  $('device').textContent='Waiting for mic permission · Esc cancels'
  let stream,context
  try{
    stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false})
    if(ticket!==request){stream.getTracks().forEach(t=>t.stop());return}
    context=new AudioContext()
    const analyser=context.createAnalyser()
    analyser.fftSize=512
    context.createMediaStreamSource(stream).connect(analyser)
    mic={context,stream,analyser,data:new Float32Array(analyser.fftSize)}
    const track=stream.getAudioTracks()[0]
    if(!track||track.readyState==='ended')throw Error()
    mic.track=track
    track.onended=()=>{if(ticket===request){stopMic();notice('Mic disconnected · voice slider and Space remain available.')}}
    const update=()=>{
      if(ticket!==request)return
      if(context.state==='closed'){stopMic();return}
      $('device').textContent=micReady()?'Mic live · Esc releases devices':'Mic muted or suspended · using manual voice'
    }
    context.onstatechange=track.onmute=track.onunmute=update
    await context.resume()
    if(ticket!==request)return
    takeOver()
    $('mic').textContent='Stop mic'
    $('mic').setAttribute('aria-pressed','true')
    update()
    notice('Mic connected · Levels stay on this page.')
  }catch{
    stream?.getTracks().forEach(t=>t.stop())
    if(context&&context!==mic?.context&&context.state!=='closed')context.close()
    if(ticket===request){stopMic();notice('Mic unavailable. Use Space or the voice slider.')}
  }
}
function micReady(){
  return mic?.context.state==='running'&&!mic.track.muted&&mic.track.readyState==='live'
}
function release(){
  stopMic()
  if(localURL){
    video.pause()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(localURL)
    localURL=null
    $('video').value=''
    $('back').value='dark'
    configure()
  }
  notice('Devices released · Manual controls available.')
}
$('disconnect').onclick=release
window.addEventListener('pagehide',()=>{
  if(recording){
    flush(false)
    checkpoint=null
    record(false)
  }
  release()
  disconnect()
})
window.addEventListener('pageshow',e=>{if(e.persisted&&follower)listen()})
function input(){
  if(automatic)return demo(p.time)
  const signals={...manual}
  if(micReady()){
    mic.analyser.getFloatTimeDomainData(mic.data)
    let energy=0
    for(let i=0;i<mic.data.length;i++)energy+=mic.data[i]*mic.data[i]
    signals.voice=Math.sqrt(energy/mic.data.length)*7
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
const layout=()=>({scale:+$('scale').value,anchor:$('anchor').value,
  water:$('water').checked,effects:$('fx').checked})
function applyLayout(next){
  if(!next)return false
  const current=layout()
  if(Object.keys(current).every(k=>current[k]===next[k]))return false
  $('scale').value=next.scale
  $('anchor').value=next.anchor
  $('water').checked=next.water
  $('fx').checked=next.effects
  return true
}
let lastMonitor=-Infinity
function monitor(signals={},now){
  // The canvas runs at display cadence. Keep the inspector readable.
  if(now!==undefined&&now-lastMonitor<90)return
  lastMonitor=now??-Infinity
  const shortcuts={voice:['Space'],smile:['KeyS'],yaw:['ArrowLeft','ArrowRight'],tilt:['ArrowUp','ArrowDown']}
  for(const key of ['voice','smile','mood','yaw','tilt']){
    const value=key==='smile'?p.bloom:p[key]
    const source=playhead>=0?'Take':automatic?'Demo':shortcuts[key]?.some(k=>held.has(k))?'Key':
      key==='voice'&&micReady()?'Mic':sources[key]||'Manual'
    $(key+'Value').value=source+' '+value.toFixed(2)
    if(document.activeElement!==$(key)||automatic||playhead>=0)
      $(key).value=signals[key]??value
  }
  const i=playhead>=0?playhead:frames.length-1
  $('seek').max=Math.max(0,frames.length-1)
  $('seek').value=Math.max(0,i)
  $('seek').disabled=recording||frames.length<2
  const next=playhead>=0&&frames[playhead+1]
  $('position').textContent=frames.length?
    (recording?(checkpoint?'Recording · shelf · ':'Recording · memory · '):playhead>=0?'Take · ':'Ready · ')+(i+1)+' / '+frames.length+
    ' · '+(frames[i].time-frames[0].time).toFixed(2)+' s'+
    (next?' · next +'+Math.round((next.time-p.time)*1000)+' ms':''):'No take yet'
}
let storage,checkpoint,lastCheckpoint,revision=0
$('recover').checked=false
const storageNotice=message=>$('storage').textContent=message
const failure=e=>storageNotice((e.message||'Storage unavailable')+' · Use Export JSON. Memory retained.')
async function refresh(selected){
  const menu=$('takes')
  const rows=await storage.list()
  const previous=selected??Number(menu.value)
  menu.replaceChildren(...rows.map(t=>new Option('#'+t.id+' '+(t.done?t.kind:'Recovery')+
    ' · '+t.count+'f · '+new Date(t.created).toLocaleString(),t.id)))
  if(rows.some(t=>t.id===previous))menu.value=previous
  $('restore').disabled=!rows.length||recording
  $('remove').disabled=$('reset').disabled=!rows.length
}
let changes
$('jump').onclick=e=>{
  e.preventDefault()
  $('history').open=true
  $('shelf').focus()
  $('history').scrollIntoView({block:'end'})
}
$('shelf').onclick=async()=>{
  try{
    storage??=await openHistory()
    await refresh()
    $('library').hidden=false
    $('shelf').textContent='Refresh shelf'
    storageNotice('This browser only · IDs follow save order. Dates use the device clock.')
    if(!changes&&window.BroadcastChannel){
      changes=new BroadcastChannel('treetuber-willow-history')
      changes.onmessage=()=>{refresh().catch(failure);storageNotice('Shelf changed in another tab. Memory retained.')}
    }
  }catch(e){failure(e)}
}
async function changed(id,message){
  changes?.postMessage('refresh')
  await refresh(id)
  storageNotice(message)
}
$('today').onclick=()=>{
  takeOver()
  const day=new Date().toISOString().slice(0,10)
  manual.bird=visitor('willow-dusk/'+day)
  notice('Willow seed · '+day+' UTC · No history written by this button.')
}
async function keep(pose){
  try{
    const take=pose?Object.assign([p],{layout:layout()}):frames
    if(!take.length)return storageNotice('Record or import a take first.')
    const id=await storage.writer(pose?'Pose':'Take')(take,true)
    await changed(id,'Saved #'+id+' in this browser.')
  }catch(e){failure(e)}
}
$('keep').onclick=()=>keep(false)
$('pose').onclick=()=>keep(true)
$('restore').onclick=async()=>{
  const ticket=++revision,id=+$('takes').value
  try{
    const take=await storage.load(id)
    if(ticket!==revision||recording)return
    frames=take
    seek(0,false)
    storageNotice('Opened #'+id+' · Resume or scrub, then Go live.')
  }catch(e){failure(e)}
}
for(const action of ['remove','reset'])$(action).onclick=async()=>{
  const id=+$('takes').value
  if(!confirm(action==='reset'?'Delete all TreeTuber history in this browser? The current take stays in memory.':
    'Delete #'+id+' from this browser? Open copies stay in memory.'))return
  try{
    ++revision
    if(action==='reset'){
      checkpoint=null
      $('recover').checked=false
      await storage.reset()
    }else await storage.remove(id)
    await changed(undefined,'Deleted from shelf · Open copies and downloads remain.')
  }catch(e){failure(e)}
}
function flush(done){
  if(!checkpoint||!frames.length||(!done&&lastCheckpoint===frames.length))return
  const writer=checkpoint
  lastCheckpoint=frames.length
  const count=frames.length
  writer(frames,done).then(id=>changed(id,(done?'Saved':'Recovery')+' #'+id+' · '+count+' frames committed.'))
    .catch(e=>{
      if(checkpoint===writer)checkpoint=null
      notice('Recovery stopped · Keep this page open and export the take.')
      failure(e)
    })
}
function record(on){
  recording=on
  if(on){
    ++revision
    if(playhead>=0)takeOver()
    frames=Object.assign([],{layouts:[]})
    checkpoint=$('recover').checked&&storage?storage.writer('Take'):null
    lastCheckpoint=0
    run(true)
  }else{
    flush(true)
    checkpoint=null
  }
  for(const id of ['recover','load','keep','replay','save','clear'])$(id).disabled=on
  $('restore').disabled=on||!$('takes').value
  $('record').textContent=on?'Stop log':'Record phases'
  $('record').setAttribute('aria-pressed',String(on))
  notice(on?(checkpoint?'Recording with local recovery.':'Recording in memory only.'):frames.length+' frames in memory.')
  monitor()
}
$('record').onclick=()=>record(!recording)
function showFrame(now){
  p=frames[playhead]
  if(applyLayout(frames.layouts?.[playhead]??frames.layout))configure()
  else draw()
  monitor({},now)
}
function seek(index,playing){
  stopMic()
  held.clear()
  automatic=false
  $('demo').setAttribute('aria-pressed','false')
  playhead=index
  elapsed=frames[index].time-frames[0].time
  last=undefined
  run(playing)
  showFrame()
  notice(playing?'Replaying '+frames.length+' frames.':'Preview · Resume here or Go live.')
}
$('seek').oninput=()=>seek(+$('seek').value,false)
$('live').onclick=()=>{takeOver();notice('Live · Adjust the controls or supply signals.')}
$('replay').onclick=()=>{
  if(!frames.length){notice('Record or load a phase log first.');return}
  seek(0,true)
}
$('save').onclick=()=>{
  if(!frames.length){notice('No log yet.');return}
  const a=document.createElement('a')
  const url=a.href=URL.createObjectURL(new Blob([encode(frames,frames.layout,frames.layouts)],{type:'application/json'}))
  a.download='willow.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
$('clear').onclick=()=>{
  if(!confirm('Clear this session’s take and signals, release devices and stop linking? The local shelf and downloads stay intact.'))return
  ++revision
  disconnect()
  release()
  held.clear()
  frames=[]
  manual={}
  sources={}
  p=initial()
  playhead=-1
  automatic=false
  $('demo').setAttribute('aria-pressed','false')
  $('name').value=''
  $('recover').checked=false
  run(false)
  configure()
  notice('Session cleared · Go live or choose Demo.')
}
$('load').onchange=async()=>{
  const file=$('load').files[0]
  if(!file)return
  $('load').value=''
  const ticket=++revision
  try{
    if(file.size>10_000_000)throw Error()
    const take=decode(await file.text())
    if(ticket!==revision||recording)return
    frames=take
    seek(0,true)
  }catch{notice('Invalid or oversized phase log. Existing take retained.')}
}
let last
function tick(now){
  const dt=Math.min(.1,(now-(last??now))/1000)
  last=now
  if(!paused){
    if(playhead>=0){
      elapsed+=dt
      while(playhead+1<frames.length&&frames[playhead+1].time-frames[0].time<=elapsed)playhead++
      showFrame(now)
      if(playhead===frames.length-1){run(false);notice('Replay complete.')}
    }else{
      const signals=input()
      p=advance(p,signals,dt)
      if(recording){
        frames.push(p)
        frames.layouts.push(layout())
        if(frames.length===18000)record(false)
        else if(frames.length===1||frames.length-lastCheckpoint>=60)flush(false)
      }
      if(!capture())monitor(signals,now)
      draw()
    }
  }
  requestAnimationFrame(tick)
}
if(!automatic){$('demo').setAttribute('aria-pressed','false');notice('Manual · Waiting for signals.')}
configure()
if(follower)listen()
else requestAnimationFrame(tick)
