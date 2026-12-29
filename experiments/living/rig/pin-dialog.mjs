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
    model.replaceChildren(...Object.entries(labels).map(([id,name])=>
      new Option(name+(report.method===id?' · chosen':'')+' ('+entry.proposals[id].join(', ')+')',id)))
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
  $('applyPins').onclick=()=>{
    if(!staged.size)return
    try{
      const next=revisePins(doc,report,staged)
      apply(next,staged.has(current().pose)?current().pose:staged.keys().next().value)
      dialog.close()
    }catch(error){$('pinStatus').textContent=error.message}
  }
  visit()
  dialog.showModal()
}
