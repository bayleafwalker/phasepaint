import {openProgram} from '../../../living/lifeblood/program.mjs'
import {revision,empty,current,adjust,backup,inspectReceipt,connect,vector} from './state.mjs'

import {edition,editions,known,compare} from './editions.mjs'

const $=id=>document.getElementById(id)
const say=message=>{$('notice').textContent=message}
const story=[
  'The ferryman waits for a sign from the shore.',
  'A light on the west pier. He knows the way home.',
  'The far bank answers. One more light will mark the channel.',
  'Two fires above the water. The last boat may pass.'
]
if(edition?.id==='warning'){
  story[0]='The east lamp is a warning here. Light it to close the channel.'
  story[1]='The west pier glows. The channel is open.'
  story[2]='A red warning burns. Hold the ferry at the far bank.'
  story[3]='The west pier is lit, but red still closes the channel.'
}
async function resource(path){
  const r=await fetch(path)
  if(!r.ok)throw Error('Missing local asset')
  return new Uint8Array(await r.arrayBuffer())
}
async function begin(){
  const raw=await resource(edition.file)
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',raw))
  if(Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')!==revision)
    throw Error('This edition has changed. Check the program before opening its saved lights.')
  const pack=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const program=await openProgram(await resource('../../../living/lifeblood/life.wasm'),new Uint8Array(pack))
  const canvas=$('bay'),ctx=canvas.getContext('2d',{alpha:false})
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
  let ms=0,base=0,frame=0,last='',running=false
  let visit,state=empty(),trial=null,channel,damaged=false,busy=false
  for(const entry of editions){
    $('edition').add(new Option(entry.title,entry.id))
    if(entry!==edition)$('source').add(new Option(entry.title,entry.digest))
  }
  $('edition').value=edition.id
  $('edition').disabled=false
  $('edition').onchange=()=>location.assign('?edition='+$('edition').value)
  const lengths=edition.id==='dusk'?[36,36,4,2,2]:[2,2,4,36,36]
  function draw(){
    const bits=current(trial??state).bits
    const ratios=vector(ms,bits)
    const key=ratios.map(([a,b],i)=>Math.floor(a*lengths[i]/b)).join(',')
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
    for(const {id,bit:mask,name} of edition.lamps){
      const on=!!(bits&mask)
      $(id).disabled=locked
      $(id).textContent=name+' · '+(on?'lit':'dark')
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
    $('review').disabled=$('source').disabled=busy||!!trial||damaged||!visit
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
    a.download='glasswater-'+edition.id+'-lights.json';a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }
  function review(receipt,prior){
    if(trial||busy||damaged||$('transfer').open)return
    if(state.serial!==prior.serial){say('Lights changed while opening. Review again.');return}
    const input=known(receipt.from)
    const list=$('choices'),title=$('origin')
    title.textContent=input.title+' → '+edition.title
    list.replaceChildren()
    const rows=compare(receipt.from,receipt.bits,revision,current(prior).bits)
    const selected=()=>Array.from(list.querySelectorAll('input:checked')).reduce((n,box)=>n|Number(box.value),0)
    const word=on=>on?'lit':'dark'
    for(const {source,target,from,here,compatible} of rows){
      const label=document.createElement('label')
      const box=document.createElement('input'),note=document.createElement('small')
      box.type='checkbox';box.value=target.bit;box.id='copy-'+target.id
      box.disabled=!compatible||from===here
      box.onchange=()=>{$('apply').disabled=!selected()}
      label.append(box,' '+target.name+' · '+word(here)+' here · '+word(from)+' there')
      if(!compatible){
        note.className='conflict'
        note.textContent='Meaning changed from “'+source.meaning+'” to “'+target.meaning+'”. Kept here. Use the switch for a new choice.'
      }else note.textContent=from===here?'Already matches':target.meaning
      label.append(note)
      list.append(label)
    }
    $('apply').disabled=true
    $('apply').onclick=()=>{
      const mask=selected()
      if(!mask)return
      $('transfer').close()
      act({...receipt,kind:'transfer',selected:mask},prior)
    }
    $('decline').onclick=()=>$('transfer').close()
    $('transfer').showModal()
  }
  $('review').onclick=async()=>{
    const prior=state
    say('')
    try{review(await visit({kind:'read-edition',from:$('source').value}),prior)}
    catch(e){say('Could not open these lights. '+e.message)}
  }
  $('open').onclick=()=>$('file').click()
  $('file').onchange=async e=>{
    const file=e.target.files[0],prior=state
    e.target.value=''
    if(!file||trial||busy)return
    try{
      if(file.size>512)throw Error()
      const receipt=await inspectReceipt(await file.text())
      if(trial||busy||damaged)return
      if(receipt.from===revision)await act({kind:'restore',bits:receipt.bits},prior)
      else review(receipt,prior)
    }catch{say('Invalid lights file or unrecognized edition. Nothing changed.')}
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
if(edition)begin().catch(e=>say(e.message))
else{
  const home=document.createElement('a')
  home.href='?edition=dusk'
  home.textContent='Return to the dusk edition'
  $('notice').replaceChildren('Unknown Gate Watch edition. ',home)
}
