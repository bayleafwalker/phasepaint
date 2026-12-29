import {openPages} from '/blood-native/transport/pages.mjs'
import {readShot,shotAt} from './shots.mjs'
import {cameraDelivery} from './glide.mjs'
const $=id=>document.getElementById(id)
const format=n=>n.toLocaleString('en-US')
async function start(){
  const {url,pin,cache}=document.body.dataset
  const [wasm,spec]=await Promise.all([
    fetch('/experiments/living/lifeblood/life.wasm').then(r=>r.arrayBuffer()),
    fetch('/camera.json').then(r=>r.json())])
  const reader=await openPages(wasm,url,pin,{cacheBytes:Number(cache)})
  const delivery=cameraDelivery(reader,spec)
  const {cameras,frames,hz,width:w,height:h}=spec
  const home=cameras.indexOf(0)>=0?cameras.indexOf(0):Math.floor(cameras.length/2)
  const canvas=$('view'),plate=document.createElement('canvas')
  canvas.width=plate.width=w;canvas.height=plate.height=h
  const view=canvas.getContext('2d',{alpha:false}),paint=plate.getContext('2d')
  view.imageSmoothingEnabled=false
  $('slot').max=cameras.length-1;$('slot').value=home
  $('t').max=frames-1;$('t').value=0
  $('full').hidden=!document.fullscreenEnabled
  $('full').onclick=()=>$('stage').requestFullscreen().catch(()=>{$('status').value='Fullscreen unavailable.'})
  let focus=[w>>1,h>>1],origin=[0,0],request=0,playing=false,timer,shown,delay=0
  let shot
  function leave(){
    shot=null
    $('manual').hidden=$('shotSeek').hidden=true
    $('shotStatus').textContent=''
  }
  function position(step=0){
    return shotAt(shot.line,shot.at+Math.ceil((shot.frame+step)*1000/hz),spec)
  }
  const bars=Array.from({length:reader.groupCount},()=>$('groups').appendChild(document.createElement('span')))
  function stats(){
    const s=delivery.stats
    $('traffic').textContent=format(s.resident)+' / '+format(reader.cacheBytes)+' decoded bytes · '+format(s.bytes)+
      ' painting bytes received · '+format(s.refetch)+' repeated'
    $('calls').textContent=s.presented+' views · '+s.waiting+' cold requests · '+s.promoted+' predictions promoted · '+
      s.evictions+' evictions · '+s.cancelled+' cancelled · '+s.failed+' failed'
    $('counts').textContent=s.groups.length+' of '+reader.groupCount+' groups resident'
    bars.forEach((b,i)=>b.classList.toggle('loaded',s.groups.includes(i)))
  }
  function draw(){
    const zoom=+$('zoom').value
    origin=[w,h].map((d,i)=>Math.max(0,Math.min(focus[i]-Math.floor(d/(2*zoom)),d-Math.ceil(d/zoom))))
    view.drawImage(plate,-origin[0]*zoom,-origin[1]*zoom,w*zoom,h*zoom)
    $('scale').value=zoom+'×'
  }
  canvas.onclick=e=>{
    if(!shown||document.fullscreenElement)return
    if(shot){cancel();leave()}
    const box=canvas.getBoundingClientRect(),z=+$('zoom').value
    focus=[origin[0]+Math.floor((e.clientX-box.left)*w/box.width/z),
      origin[1]+Math.floor((e.clientY-box.top)*h/box.height/z)]
    draw()
  }
  function pause(){
    playing=false;clearTimeout(timer);$('play').textContent='Play'
  }
  function cancel(){
    pause();request++;delivery.cancel()
    if(shown){$('slot').value=shown.slot;$('t').value=shown.t;$('status').value='Paused'}
  }
  async function show(){
    clearTimeout(timer)
    const token=++request,begin=performance.now()
    const pose=shot?position():{slot:+$('slot').value,t:+$('t').value}
    const {slot,t}=pose
    const direction=Math.sign(slot-(shown?.slot??slot))
    $('retry').hidden=true
    $('status').value='Loading camera…'
    try{
      const rgba=await delivery.seek({slot,t})
      if(!rgba||request!==token)return
      if(shot){
        $('slot').value=slot;$('t').value=t;$('zoom').value=pose.zoom
        focus=[pose.x,pose.y]
        $('at').value=pose.at
        $('shotStatus').textContent='Key '+(pose.i+1)+' of '+shot.line.keys.length+' · '+pose.at+' ms'
      }
      paint.putImageData(new ImageData(rgba,w,h),0,0)
      draw()
      delay=performance.now()-begin
      shown=pose
      canvas.dataset.pose=slot+','+t
      $('position').value=cameras[slot];$('sample').value=t
      $('timing').textContent='Latest view · '+delay.toFixed(2)+' ms'
      $('status').value=w+' × '+h+' · '+hz+' Hz'
      stats()
      if(playing)timer=setTimeout(()=>{
        if(shot)shot.frame++
        else $('t').value=(t+1)%frames
        show()
      },Math.max(0,1000/hz-delay))
      if($('ahead').checked&&(playing||direction)){
        const next=playing?(shot?position(1):{slot,t:(t+1)%frames}):{slot:slot+direction,t}
        if(next.slot>=0&&next.slot<cameras.length)
          delivery.anticipate(next).catch(()=>false).finally(stats)
      }
    }catch(error){
      if(request!==token)return
      pause();stats()
      $('status').value=error.message.includes('budget')?'View exceeds cache budget. Choose another view.':'Load failed. Last frame retained.'
      $('retry').hidden=false
    }
  }
  $('controls').disabled=false
  $('retry').onclick=show
  $('openShot').onclick=()=>$('shotFile').click()
  $('shotFile').onchange=async e=>{
    const file=e.target.files[0]
    e.target.value=''
    if(!file)return
    cancel()
    const token=request
    try{
      if(file.size>128*1024)throw Error('Shot exceeds 128 KiB')
      const loaded=await readShot(await file.text(),spec)
      if(token!==request)return
      shot={...loaded,frame:0}
      $('manual').hidden=$('shotSeek').hidden=false
      $('at').max=shot.line.total-1
      show()
    }catch(error){if(token===request)$('shotStatus').textContent=error.message}
  }
  $('manual').onclick=()=>{cancel();leave()}
  $('at').onchange=()=>{
    if(!shot)return
    const ms=$('at').valueAsNumber
    if(!Number.isSafeInteger(ms)||ms<0||ms>=shot.line.total){
      $('at').value=position().at
      $('shotStatus').textContent='Choose a whole millisecond within the shot.'
      return
    }
    pause();shot.at=ms;shot.frame=0;show()
  }
  $('zoom').oninput=()=>{if(shot){cancel();leave()}draw()}
  $('slot').oninput=()=>{leave();show()}
  $('t').oninput=()=>{pause();leave();show()}
  $('play').onclick=()=>{
    if(playing)return cancel()
    playing=true;$('play').textContent='Pause';show()
  }
  $('ahead').onchange=()=>{delivery.cancel();show()}
  $('home').onclick=()=>{
    pause();leave();focus=[w>>1,h>>1];$('zoom').value=1;$('slot').value=home;$('t').value=0;show()
  }
  document.onvisibilitychange=()=>{if(document.hidden)cancel()}
  await show()
}
start().catch(e=>{
  $('status').value=e.message
  $('retry').hidden=false;$('retry').onclick=()=>location.reload()
})
