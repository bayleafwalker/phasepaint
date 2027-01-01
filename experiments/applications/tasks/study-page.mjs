import {wavePlate,bellPlate} from './art.mjs'
import {briefs} from './briefs.mjs'
import {plan,readers,ferryPose,verifyResponse} from './study.mjs'
import {readKit,checksum} from './materials.mjs'
import {openProgram} from '../../living/lifeblood/program.mjs'

const $=id=>document.getElementById(id)
const practice=new URLSearchParams(location.search).has('practice')
$('kind').textContent=practice?'PRACTICE · SYNTHETIC':'INDEPENDENT REVIEW'
$('practice').hidden=practice
let data,kit,tasks,task,programs,step,render,frame,frequency,start,active,actions,pauses,reviewed
const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]
const node=(tag,text='')=>{const el=document.createElement(tag);el.textContent=text;return el}
const error=e=>$('error').textContent=e.message
function stop(){
  cancelAnimationFrame(frame)
  frame=null
  $('play').textContent='Play'
}
function seek(value){
  step=value
  $('time').value=step
  $('position').textContent=(step/frequency).toFixed(3)+' s'
  render(step)
  if(step>0)reviewed=true
}
$('play').onclick=()=>{
  actions++
  if(frame)return stop()
  const origin=performance.now(),initial=step
  const loop=t=>{
    const v=(initial+Math.floor(Math.max(0,t-origin)*frequency/1000))%(Number($('time').max)+1)
    if(v!==step)seek(v)
    frame=requestAnimationFrame(loop)
  }
  $('play').textContent='Pause'
  frame=requestAnimationFrame(loop)
}
$('step').onclick=()=>{actions++;stop();seek((step+1)%(Number($('time').max)+1))}
$('time').oninput=()=>{actions++;stop();seek(+$('time').value)}
document.onvisibilitychange=()=>{
  if(!task)return
  if(document.hidden){stop();pauses++;active+=performance.now()-start}
  else start=performance.now()
}
function field(parent,name,prompt,options){
  const label=node('label',prompt),control=node(options?'select':'input')
  control.name=name
  control.required=true
  if(options){
    control.add(new Option('Choose',''))
    for(const choice of options)control.add(new Option(choice,choice))
  }else{
    control.type='text'
    control.pattern='[0-9]{1,3}|unsure'
    control.maxLength=6
    control.placeholder='or unsure'
  }
  label.append(control)
  parent.append(label)
}
function reader(){
  const wave=task.id==='wave',q=readers[task.id][task.variant]
  const fig=$('fig'),fields=$('questions')
  fig.hidden=false
  fig.width=wave?192:396
  fig.height=wave?62:68
  const ctx=fig.getContext('2d')
  $('transport').hidden=!task.interactive
  $('heading').textContent=(wave?'A crest in motion':'Two bells')+(task.interactive?' · interactive':' · still')
  frequency=wave?8:1
  $('time').max=wave?31:132
  if(wave){
    $('prompt').textContent='Both strips turn once every four seconds. Phase at pixel x is slope × x minus 16 steps per second, wrapping at 64 steps. The top slope is +1. The bottom slope is '+q.slope+'. Long ruler marks are 16 pixels apart. Follow a bright crest for one second.'
    field(fields,'farther','Which travels farther?',['top','bottom','equal','unsure'])
    field(fields,'direction','Bottom direction',['left','right','unsure'])
    field(fields,'distance','Bottom distance in pixels')
    render=t=>wavePlate(ctx,q.slope,t)
  }else{
    $('prompt').textContent='Both bells ring at second zero. Gold rings every '+q.a+' seconds and blue every '+q.b+'. Small ticks are seconds. Tall ticks mark ringing. When do both first ring together again?'
    field(fields,'seconds','First later second')
    render=t=>bellPlate(ctx,q.a,q.b,t)
  }
  fig.setAttribute('aria-label',$('prompt').textContent)
  $('reminder').textContent='Enter whole numbers or “unsure”. Recorded answers are final.'
}
function motion(){
  const ferry=data.mode==='artist',title={crossing:'Boat and reflected lights',current:'Water and moon road',wind:'Scarf and clouds'}
  $('heading').textContent=ferry?title[task.id]:'Harbour lights'
  $('prompt').textContent=ferry?'Compare the three timings. Watch the moving detail with its surroundings.':
    briefs.find(b=>b.id===task.id).brief
  $('transport').hidden=false
  $('fig').hidden=true
  $('reminder').textContent='View motion before rating. 1 means poor, 5 excellent. Ties are welcome. All available views use the same timeline.'
  frequency=ferry?144:8
  $('time').max=ferry?34559:7
  const views=[]
  task.order.forEach((v,i)=>{
    const painter=ferry?programs:programs[task.id][v]
    const card=node('article')
    card.append(node('strong','View '+(i+1)))
    $('cards').append(card)
    if(!painter){card.append(node('p','No renderable entry'));return}
    const canvas=node('canvas')
    canvas.width=painter.width
    canvas.height=painter.height
    canvas.setAttribute('aria-label','View '+(i+1))
    const ctx=canvas.getContext('2d')
    card.append(canvas)
    for(const key of ['readability','appeal'])field(card,key+i,key,['1','2','3','4','5'])
    views.push(t=>{
      const vector=ferry?ferryPose(task.id,v,t):[[t,8],[t,8]]
      ctx.putImageData(new ImageData(painter.drawPhases(vector),canvas.width,canvas.height),0,0)
    })
  })
  render=t=>views.forEach(fn=>fn(t))
  reviewed=!views.length
}
function show(){
  stop()
  $('error').textContent=''
  $('notes').value=''
  $('questions').replaceChildren()
  $('cards').replaceChildren()
  task=tasks[data.rows.length]
  $('trial').hidden=!task
  $('done').hidden=!!task
  if(!task){
    verifyResponse(data,kit)
    $('progress').textContent='Complete'
    $('save').focus()
    return
  }
  $('progress').textContent=(data.rows.length+1)+' / '+tasks.length
  reviewed=false
  if(data.mode==='reader')reader()
  else motion()
  seek(0)
  active=actions=pauses=0
  start=performance.now()
  $('heading').focus()
}
$('record').onsubmit=e=>{
  e.preventDefault()
  if(data.mode!=='reader'&&!reviewed)return error(Error('Play or step to see the motion first.'))
  const raw=Object.fromEntries(new FormData(e.target))
  const answers=data.mode==='reader'?raw:task.order.map((_,i)=>raw['appeal'+i]?
    {appeal:raw['appeal'+i],readability:raw['readability'+i]}:null)
  data.rows.push({task,answers,activeMs:Math.round(active+performance.now()-start),actions,pauses,note:$('notes').value})
  show()
}
$('mode').onchange=()=>{
  $('group').hidden=$('mode').value!=='reader'
  $('upload').hidden=$('mode').value!=='harbour'
  $('kit').required=!$('upload').hidden
}
async function bounded(stream,limit){
  const reader=stream.getReader(),chunks=[]
  let size=0
  try{
    for(;;){
      const {done,value}=await reader.read()
      if(done)break
      size+=value.length
      if(size>limit){await reader.cancel();throw Error('Asset too large')}
      chunks.push(value)
    }
    return new Uint8Array(await new Blob(chunks).arrayBuffer())
  }finally{reader.releaseLock()}
}
const decode=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0))
async function asset(url){
  if(globalThis.embeddedStudy)return decode(globalThis.embeddedStudy[url])
  const response=await fetch(url)
  if(!response.ok)throw Error('Missing local asset '+url)
  return bounded(response.body,1024*1024)
}
$('setup').onsubmit=async e=>{
  e.preventDefault()
  $('setup').inert=true
  const mode=$('mode').value,slot=mode==='reader'?+$('slot').value:0
  try{
    let revision='figures-1'
    if(mode!=='reader'){
      const wasm=await asset('../../living/lifeblood/life.wasm')
      if(mode==='artist'){
        const gzip=await asset('../../living/ferry/last-ferry.qfp.gz')
        revision=await checksum(gzip)
        const stream=new Blob([gzip]).stream().pipeThrough(new DecompressionStream('gzip'))
        programs=await openProgram(wasm,await bounded(stream,256*1024))
        if(programs.clockCount!==3||programs.width!==160||programs.height!==80)throw Error('Wrong ferry program')
      }else{
        const file=$('kit').files[0]
        if(file.size>1024*1024)throw Error('Kit too large')
        ;({kit,revision}=await readKit(new Uint8Array(await file.arrayBuffer())))
        programs={}
        for(const t of kit.tasks){
          programs[t.id]=[]
          for(const input of t.packs){
            const painter=input?await openProgram(wasm,decode(input)):null
            if(painter&&(painter.width!==16||painter.height!==12||painter.clockCount!==2))throw Error('Wrong harbour program')
            programs[t.id].push(painter)
          }
        }
      }
    }
    const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
    data={version:1,kind:practice?'synthetic':'participant',id,mode,seed:random(),slot,revision,rows:[]}
    tasks=plan(mode,slot,data.seed,kit)
    $('home').hidden=true
    show()
  }catch(e){error(e)}
  finally{$('setup').inert=false}
}
$('save').onclick=()=>{
  const link=node('a')
  link.download=data.kind+'-'+data.mode+'-'+data.id+'.json'
  link.href=URL.createObjectURL(new Blob([JSON.stringify(verifyResponse(data,kit),null,2)],{type:'application/json'}))
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
$('leave').onclick=$('clear').onclick=()=>{
  stop()
  data=kit=tasks=programs=render=task=null
  $('record').reset()
  $('setup').reset()
  location.reload()
}
