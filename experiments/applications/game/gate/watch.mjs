import {openProgram} from '../../../living/lifeblood/program.mjs'
import {revision,empty,current,adjust,backup,recover,connect,vector} from './state.mjs'

const $=id=>document.getElementById(id)
const say=message=>{$('notice').textContent=message}
const story=[
  'The ferryman waits for a sign from the shore.',
  'A light on the west pier. He knows the way home.',
  'The far bank answers. One more light will mark the channel.',
  'Two fires above the water. The last boat may pass.'
]
async function resource(path){
  const r=await fetch(path)
  if(!r.ok)throw Error('Missing local asset')
  return new Uint8Array(await r.arrayBuffer())
}
async function begin(){
  const raw=await resource('demo.qfp.gz')
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',raw))
  if(Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')!==revision)
    throw Error('This edition has changed. Check the program before opening its saved lights.')
  const pack=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const program=await openProgram(await resource('../../../living/lifeblood/life.wasm'),new Uint8Array(pack))
  const canvas=$('bay'),ctx=canvas.getContext('2d',{alpha:false})
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
  let ms=0,base=0,frame=0,last='',running=false
  let visit,state=empty(),trial=null,channel,damaged=false,busy=false
  function draw(){
    const bits=current(trial??state).bits
    const ratios=vector(ms,bits)
    const key=ratios.map(([a,b],i)=>Math.floor(a*[36,36,4,2,2][i]/b)).join(',')
    if(last!==key){
      const pixels=program.drawPhases(ratios)
      ctx.putImageData(new ImageData(pixels,program.width,program.height),0,0)
      last=key
    }
    $('time').value=ms
    $('seconds').value=(ms/1000).toFixed(1)+' s'
  }
  function loop(now){
    ms=Math.max(0,Math.floor(now-base))%36000
    draw()
    frame=requestAnimationFrame(loop)
  }
  function play(on){
    cancelAnimationFrame(frame)
    running=on
    $('play').textContent=on?'Pause':'Play'
    if(on){base=performance.now()-ms;frame=requestAnimationFrame(loop)}
  }
  function show(){
    const view=trial??state,{bits,at}=current(view)
    const locked=busy||(damaged&&!trial)
    for(const [id,mask] of [['west',1],['east',2]]){
      const on=!!(bits&mask)
      $(id).disabled=locked
      $(id).textContent=(mask===1?'West':'East')+' lamp · '+(on?'lit':'dark')
      $(id).setAttribute('aria-pressed',String(on))
    }
    $('story').textContent=story[bits]
    $('undo').disabled=locked||!view.index
    $('redo').disabled=locked||view.index+1>=view.history.length
    $('preview').disabled=busy
    $('preview').textContent=trial?'Exit preview':'Preview'
    $('preview').setAttribute('aria-pressed',String(!!trial))
    $('save').disabled=$('open').disabled=busy||!!trial||damaged
    $('reset').disabled=busy||!!trial
    $('status').textContent=trial?'Preview · changes are temporary':damaged?'History unavailable · clear to restart':
      !visit?'This tab only · save a copy':at?'Saved here · '+new Date(at).toLocaleString():'No saved lights'
    draw()
  }
  async function refresh(){
    if(!visit)return
    try{
      const latest=await visit()
      if(latest.serial>=state.serial){state=latest;damaged=false;show()}
    }catch(error){damaged=true;say(error.message);show()}
  }
  async function act(action,prior=state){
    if(busy||damaged&&!trial&&action.kind!=='repair')return
    say('')
    busy=true;show()
    try{
      if(trial)trial=adjust(trial,action,trial)
      else if(visit){
        state=await visit(action,prior)
        damaged=false
        channel?.postMessage('refresh')
      }else state=adjust(state,action,prior)
    }catch(error){
      await refresh()
      say('Could not save this change. '+error.message)
    }finally{busy=false;show()}
  }
  $('play').onclick=()=>play(!running)
  $('time').oninput=e=>{play(false);ms=Number(e.target.value);draw()}
  $('preview').onclick=async()=>{
    trial=trial?null:structuredClone(state)
    say('')
    if(!trial)await refresh()
    show()
  }
  for(const [id,mask] of [['west',1],['east',2]])
    $(id).onclick=()=>act({kind:'switch',mask,on:!(current(trial??state).bits&mask)})
  for(const kind of ['undo','redo'])$(kind).onclick=()=>act({kind})
  canvas.onclick=e=>{
    const rect=canvas.getBoundingClientRect()
    const x=(e.clientX-rect.left)*160/rect.width,y=(e.clientY-rect.top)*96/rect.height
    if(Math.abs(y-45)<=13){
      if(Math.abs(x-18)<=11)$('west').click()
      if(Math.abs(x-141)<=11)$('east').click()
    }
  }
  $('reset').onclick=()=>{
    const prior=state,kind=damaged?'repair':'forget'
    $('confirm').showModal()
    $('erase').onclick=()=>{$('confirm').close();act({kind},prior)}
  }
  $('cancel').onclick=()=>$('confirm').close()
  $('save').onclick=async()=>{
    const text=await backup(current(state).bits)
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([text],{type:'application/json'}))
    a.download='glasswater-lights.json';a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }
  $('open').onclick=()=>$('file').click()
  $('file').onchange=async e=>{
    const file=e.target.files[0],prior=state
    e.target.value=''
    if(!file||trial||busy)return
    try{
      if(file.size>512)throw Error()
      const bits=await recover(await file.text())
      if(!trial)await act({kind:'restore',bits},prior)
    }catch{say('Invalid lights file for this edition. Nothing changed.')}
  }
  say('')
  try{visit=await connect()}catch{say('Browser storage is unavailable. Download your lights to keep them.')}
  if(visit&&typeof BroadcastChannel!=='undefined'){
    channel=new BroadcastChannel('phasepaint-gate-'+revision)
    channel.onmessage=refresh
  }
  await refresh()
  window.addEventListener('pageshow',refresh)
  window.addEventListener('focus',refresh)
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)play(false)
    else refresh()
  })
  $('controls').hidden=false
  show();play(!reduced)
}
begin().catch(e=>say(e.message))
