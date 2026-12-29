import {openProgram} from '../../../living/lifeblood/program.mjs'
import {editions} from './editions.mjs'
import {vector,inspectReceipt} from './state.mjs'
import {rehearse} from './rehearsal.mjs'

const $=id=>document.getElementById(id)
async function resource(path){
  const r=await fetch(path)
  if(!r.ok)throw Error('Missing local asset')
  return new Uint8Array(await r.arrayBuffer())
}
async function start(){
  const wasm=await resource('../../../living/lifeblood/life.wasm')
  const programs=new Map()
  for(const entry of editions){
    const raw=await resource(entry.file)
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',raw))
    if(Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')!==entry.digest)
      throw Error('Unexpected artwork for '+entry.title)
    const pack=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    programs.set(entry,await openProgram(wasm,new Uint8Array(pack)))
    for(const id of ['from','dest'])$(id).add(new Option(entry.title,entry.id))
  }
  $('dest').value='moon'
  const controls=[1,2].map(bit=>{
    const el=$('row').content.firstElementChild.cloneNode(true)
    $('lamps').append(el)
    return {el,bit,name:el.querySelector('input'),take:el.querySelector('.take'),retire:el.querySelector('.retire')}
  })
  function paint(id,entry,bits,ms){
    const program=programs.get(entry),pose=vector(ms,bits,entry)
    const events=program.eventsAtPhases(pose)
    for(const lamp of entry.lamps)if(events.includes(lamp.event)!==Boolean(bits&lamp.bit))
      throw Error('Unexpected '+lamp.name+' event in '+entry.title)
    const frame=new ImageData(new Uint8ClampedArray(program.drawPhases(pose)),program.width,program.height)
    $(id).getContext('2d').putImageData(frame,0,0)
    $(id+'Events').textContent=events.join(' · ')||'No active events'
  }
  const flags=fn=>controls.reduce((v,c)=>v|(fn(c)?c.bit:0),0)
  const on=(v,b)=>v&b?'on':'off'
  function render(){
    const a=editions.find(e=>e.id===$('from').value),b=editions.find(e=>e.id===$('dest').value)
    const ms=Number($('time').value),bits=flags(c=>$('old'+c.bit).checked)
    const {rows,before,after}=rehearse(a.digest,bits,b.digest,flags(c=>$('here'+c.bit).checked),
      flags(c=>c.take.checked),flags(c=>c.retire.checked),controls.map(c=>c.name.value))
    for(const {source,target,status,name} of rows){
      const {bit}=target,{el,take,retire,name:field}=controls[bit-1]
      el.querySelector('h2').textContent=source.name+' → '+(retire.checked?'retired':name)
      field.placeholder=target.name
      field.disabled=$('here'+bit).disabled=retire.checked
      $('here'+bit).indeterminate=retire.checked
      take.disabled=status==='retired'||status==='changed'
      take.indeterminate=take.disabled
      el.querySelector('p').textContent=source.meaning+' → '+(retire.checked?'No switch':target.meaning)
      el.querySelector('output').textContent=({
        retired:'Removed · no choice travels',changed:'Meaning changed · keep '+on(before,bit),
        kept:'Keep '+on(before,bit),carried:'Carry '+on(after,bit)
      })[status]
    }
    $('seconds').textContent=(ms/1000).toFixed(3)+' s'
    $('result').textContent='West '+on(after,1)+' · East '+on(after,2)
    paint('old',a,bits,ms)
    paint('before',b,before,ms)
    paint('after',b,after,ms)
  }
  $('desk').oninput=e=>{if(e.target!==$('file'))render()}
  $('warning').onclick=()=>{
    $('from').value='dusk'
    $('dest').value='warning'
    $('old2').checked=true
    $('here2').checked=controls[1].retire.checked=false
    controls[1].name.value=''
    render()
  }
  $('file').onchange=async e=>{
    const [file]=e.target.files
    e.target.value=''
    if(!file)return
    $('desk').inert=true
    try{
      if(file.size>512)throw Error('Oversize lamp file')
      const {from,bits}=await inspectReceipt(await file.text())
      $('from').value=editions.find(entry=>entry.digest===from).id
      for(const {bit} of controls)$('old'+bit).checked=!!(bits&bit)
      render()
      $('notice').textContent='Loaded a copy. Changes here stay in this rehearsal.'
    }catch(error){$('notice').textContent=error.message}
    finally{$('desk').inert=false}
  }
  render()
  $('desk').hidden=false
  $('notice').textContent=''
}
start().catch(e=>{$('notice').textContent=e.message})
