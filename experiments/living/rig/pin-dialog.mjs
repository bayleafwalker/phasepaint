import {accepted,learn} from './choices.mjs'
import {prepare,renderValidated} from '../render.mjs'
import {frames} from './model.mjs'
import {revisePins} from './pin-review.mjs'

const $=id=>document.getElementById(id)
const labels={interpolate:'Linear',hold:'Hold',hermite:'Hermite',harmonic:'Harmonic',
  linearGraph:'Linear graph',compact:'Compact graph',graph:'Graph'}
const layer=(doc,report)=>doc.scene.layers.find(l=>l.id===report.layer)

function view(doc,report,pose,[x,y]){
  const l=layer(doc,report),scene=prepare(doc.scene)
  const phases=Object.fromEntries(scene.clocks.map(c=>[c.id,c.id===l.clock?[pose-1,l.joints[0].path.length]:[0,1]]))
  const {width:w,height:h}=scene
  const pixels=renderValidated(scene,phases)
  const canvas=document.createElement('canvas'),crop=$('pinCrop').checked
  canvas.width=crop?Math.min(w,40):w
  canvas.height=crop?Math.min(h,40):h
  const left=Math.max(0,Math.min(x-20,w-canvas.width))
  const top=Math.max(0,Math.min(y-20,h-canvas.height))
  canvas.getContext('2d').putImageData(new ImageData(pixels,w,h),-left,-top)
  return canvas.toDataURL()
}

export function reviewPins(doc,report,apply){
  const dialog=$('pinsDialog'),menu=$('suspect'),model=$('proposal')
  const staged=new Map()
  let rank=null,used=false,ticket=0,applying=false
  $('pinPreferences').open=false
  $('exportChoices').checked=false
  $('choiceStatus').textContent=''
  $('useChoices').onclick=()=>$('choiceFiles').click()
  function updateExport(){
    const available=!used&&report.inspect.some(e=>e.spread>0&&staged.has(e.pose))
    $('exportChoices').disabled=!available
    if(!available)$('exportChoices').checked=false
    $('choiceHint').textContent=used?'Export disabled after using other choices. Reopen this report for independent review.':
      available?'Includes method scores and project fingerprints. No art or pin locations.':
      'Keep a pin with differing proposals to enable a choice download.'
    $('noChoices').disabled=!rank
  }
  $('choiceFiles').onchange=async e=>{
    const token=++ticket,files=Array.from(e.target.files)
    e.target.value=''
    if(!files.length)return
    try{
      if(files.length>32||files.some(f=>f.size>128*1024))throw Error('Use up to 32 files of 128 KiB each')
      const next=await learn(doc,report,await Promise.all(files.map(async f=>JSON.parse(await f.text()))))
      if(!dialog.open||token!==ticket||applying)return
      rank=next
      used=true
      visit()
    }catch(error){
      if(token===ticket&&dialog.open)$('choiceStatus').textContent=error.message
    }
  }
  $('noChoices').onclick=()=>{ticket++;rank=null;visit()}
  dialog.onclose=()=>{
    ticket++
    rank=null
    staged.clear()
    $('choiceFiles').value=''
    $('exportChoices').checked=false
  }
  const current=()=>report.inspect[menu.selectedIndex]
  const pin=()=>frames(layer(doc,report),current().pose-1).get(report.joint).pin
  $('pinsSource').textContent=report.scene+' · '+report.layer+' / '+report.joint+
    '. Spread is the largest distance between proposals. Inspect each change before applying.'
  menu.replaceChildren(...report.inspect.map(({pose,spread})=>
    new Option('Pose '+pose+' · '+spread.toFixed(2)+' px',pose)))
  $('nextSuspect').disabled=report.inspect.length===1
  $('pinCrop').checked=false
  function preview(){
    const {pose,proposals}=current(),now=pin(),next=proposals[model.value]
    const keep=staged.get(pose)
    updateExport()
    $('stagePin').disabled=true
    $('dropPin').disabled=!keep
    $('applyPins').disabled=!staged.size
    $('applyPins').textContent='Apply '+staged.size+(staged.size===1?' choice':' choices')
    $('currentArt').src=view(doc,report,pose,now)
    try{
      const draft=revisePins(doc,report,[[pose,model.value]])
      $('proposedArt').src=view(draft,report,pose,now)
      $('stagePin').disabled=String(now)===String(next)||keep===model.value
      $('pinStatus').textContent='Canvas ('+now.join(', ')+') → ('+next.join(', ')+') · '+
        (String(now)===String(next)?'same position':'preview')+
        (keep?' · kept '+labels[keep]:'')
    }catch(error){
      $('proposedArt').removeAttribute('src')
      $('pinStatus').textContent=error.message
    }
  }
  function visit(){
    const entry=current()
    const result=rank?.(entry)
    const order=result?.order??[report.method,...Object.keys(labels).filter(name=>name!==report.method)]
    $('tryChoice').disabled=!result?.support
    $('tryChoice').onclick=()=>{model.value=order[0];preview()}
    $('choiceStatus').textContent=result?.support?
      'Local ranking · '+labels[order[0]]+' first from '+result.support+' rig(s). Original choice stays selected until you preview.':
      rank?'No comparable choices for this pin. Using original order.':'Using the predictor’s original choice.'
    model.replaceChildren(...order.map(id=>
      new Option(labels[id]+(report.method===id?' · chosen':'')+' ('+entry.proposals[id].join(', ')+')',id)))
    model.value=staged.get(entry.pose)??report.method
    preview()
  }
  menu.onchange=visit
  model.onchange=$('pinCrop').onchange=preview
  $('nextSuspect').onclick=()=>{
    menu.selectedIndex=(menu.selectedIndex+1)%report.inspect.length
    visit()
  }
  $('stagePin').onclick=()=>{
    staged.set(current().pose,model.value)
    preview()
  }
  $('dropPin').onclick=()=>{staged.delete(current().pose);visit()}
  $('cancelPins').onclick=()=>dialog.close()
  $('applyPins').onclick=async()=>{
    if(!staged.size||applying)return
    const choices=new Map(staged),token=++ticket
    applying=true
    try{
      const next=revisePins(doc,report,choices)
      const pending=!used&&$('exportChoices').checked?await accepted(doc,report,choices):null
      if(!dialog.open||token!==ticket)return
      apply(next,choices.has(current().pose)?current().pose:choices.keys().next().value)
      if(pending){
        const link=document.createElement('a')
        link.href=URL.createObjectURL(new Blob([JSON.stringify(pending)],{type:'application/json'}))
        link.download='pin-choices.json'
        link.click()
        setTimeout(()=>URL.revokeObjectURL(link.href),30000)
      }
      dialog.close()
    }catch(error){$('pinStatus').textContent=error.message}
    finally{applying=false}
  }
  visit()
  dialog.showModal()
}
