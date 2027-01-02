import { MAX_POSES } from '../clocks.mjs';
import {prepare,renderValidated} from '../render.mjs'
import {decodeCoverage} from '../masks.mjs'
import {contacts,convert,encode,frames,linked,project,track} from './model.mjs'
import {readArtwork,revise} from './revision.mjs'
import {reviewPins} from './pin-dialog.mjs'
import {readPins} from './pin-review.mjs'
import {dusk} from './dusk.mjs'
import {pack} from '../bundle.mjs'
import {studio} from '../shell/shell.mjs'
import {send,receive} from '../shell/handoff.mjs'

const $=id=>document.getElementById(id)
const canvas=document.querySelector('canvas'), svg=document.querySelector('svg')
const ctx=canvas.getContext('2d')
let state, timer, drag, preview
const past=[],future=[]
const layer=s=>s.doc.scene.layers.find(l=>l.id===s.layer)
const joint=s=>layer(s).joints.find(j=>j.id===s.joint)
const part=s=>layer(s).parts.find(p=>p.id===s.part)
const count=s=>layer(s).joints?.[0].path.length??1
const source=(doc,l)=>!doc.links.some(k=>k.target===l.id)
const unique=(items,stem)=>{
  let n=1
  while(items.some(x=>x.id===stem+n)) n++
  return stem+n
}
function select(s,l){
  s.layer=l.id
  s.i=0
  s.joint=l.joints?.at(-1).id
  s.part=l.parts?.find(p=>p.joint===s.joint)?.id??l.parts?.[0].id
}
function open(data){
  const doc=project(data), layers=doc.scene.layers
  const l=layers.find(l=>l.kind==='articulated'&&source(doc,l))??layers.find(l=>l.kind==='pose')??layers[0]
  if(!l)throw Error('Scene has no layers to edit')
  const s={doc}
  select(s,l)
  check(s)
  if(state){past.push(state);if(past.length>40)past.shift();future.length=0}
  $('points').value=''
  state=s
  $('tool').value='move'
  $('zoom').value='1'
  draw()
}
function check(s){
  const scene=prepare(s.doc.scene)
  if(scene.width*scene.height*scene.layers.length>16000000)throw Error('Scene exceeds full preview coverage budget')
}
function stop(){
  clearInterval(timer)
  timer=null
  $('play').textContent='Play'
}
function attempt(fn){
  stop()
  $('error').textContent=''
  try{fn()}catch(e){$('error').textContent=e.message;draw()}
}
function change(edit,base=state){
  const s=structuredClone(base)
  edit(s,layer(s),s.i)
  project(s.doc,true)
  check(s)
  return s
}
function commit(s){
  past.push(state)
  if(past.length>40)past.shift()
  future.length=0
  state=s
  draw()
}
const update=edit=>attempt(()=>commit(change(edit)))
function travel(from,to){
  if(!from.length)return
  to.push(state)
  state=from.pop()
  draw()
}
const click=(id,fn)=>$(id).onclick=()=>attempt(fn)
click('undo',()=>travel(past,future))
click('redo',()=>travel(future,past))
click('open',()=>$('file').click())
click('predictions',()=>$('report').click())
click('revise',()=>$('revision').click())
let request=0, incoming, candidate
$('report').onchange=async e=>{
  const file=e.target.files[0],ticket=++request,base=state
  e.target.value=''
  if(!file)return
  stop()
  $('error').textContent=''
  try{
    if(file.size>1024*1024)throw Error('Prediction report exceeds 1 MiB')
    const report=await readPins(base.doc,JSON.parse(await file.text()))
    if(ticket!==request)return
    function unchanged(){
      if(base!==state||drag)throw Error('The active painting changed. Select the report again.')
    }
    unchanged()
    stop()
    reviewPins(base.doc,report,(doc,pose)=>{
      unchanged()
      const s={doc}
      select(s,doc.scene.layers.find(l=>l.id===report.layer))
      s.joint=report.joint
      s.part=layer(s).parts.find(p=>p.joint===s.joint)?.id??s.part
      s.i=pose-1
      check(s)
      $('points').value=''
      commit(s)
    })
  }catch(error){if(ticket===request)$('error').textContent=error.message}
}
function review(){
  candidate=null
  $('accept').disabled=true
  try{
    const {doc,notes}=revise(state.doc,incoming,{motion:$('motion').checked,replace:$('replace').checked})
    check({doc})
    candidate=doc
    $('accept').disabled=false
    $('changes').textContent=notes.join('\n')||'The revised painting has no existing attachments.'
  }catch(e){$('changes').textContent=e.message}
}
$('motion').onchange=$('replace').onchange=review
$('review').onclose=()=>{incoming=candidate=null}
$('cancel').onclick=()=>$('review').close()
$('accept').onclick=()=>{
  const doc=candidate
  if(!doc)return
  $('review').close()
  attempt(()=>open(doc))
}
for(const id of ['file','revision'])$(id).onchange=async e=>{
  const f=e.target.files[0],ticket=++request,base=state
  e.target.value=''
  if(!f)return
  try{
    if(f.size>64*1024*1024)throw Error('File exceeds 64 MiB')
    const data=await readArtwork(new Uint8Array(await f.arrayBuffer()),base.doc.scene.id)
    if(ticket!==request)return
    if(state!==base||drag)throw Error('The active painting changed. Select the file again.')
    attempt(()=>{
      if(id==='file')return open(data)
      incoming=data
      $('motion').checked=$('replace').checked=false
      review()
      $('review').showModal()
    })
  }catch(err){if(ticket===request)$('error').textContent=err.message}
}
function save(full){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(full?state.doc:state.doc.scene)],{type:'application/json'}))
  a.download=state.doc.scene.id+(full?'.rig.json':'.json')
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
click('save',()=>save(true))
click('export',()=>save(false))

function options(id,items,value){
  $(id).replaceChildren(...items.map(item=>new Option(item.id,item.id)))
  $(id).value=value
}
function clearPreview(){
  preview=null
  $('comparison').textContent=''
}
function draw(){
  clearPreview()
  const s=state,l=layer(s),scene=s.doc.scene
  $('undo').disabled=!past.length
  $('redo').disabled=!future.length
  $('name').textContent=scene.id
  $('size').textContent=scene.width+' × '+scene.height+'  /  v'+scene.version
  options('layer',scene.layers.filter(l=>source(s.doc,l)),l.id)
  $('convert').hidden=!!l.joints
  $('convert').disabled=l.kind==='ripple'
  $('inspector').hidden=!l.joints
  for(const id of ['tool','play','next','back','onion'])$(id).disabled=!l.joints
  hint(l)
  inspector(s,l,scene)
  timeline()
  paint(s)
}
function hint(l){
  $('hint').textContent=!l.joints?'Choose a rig or convert a plate, mask or pose.':{
    move:'Drag the selected pin or drag anywhere to shift this pose. Arrow keys nudge by one pixel.',
    pivot:'Click the new socket on the posed part. This changes every pose.',
    paint:'Draw inside the outlined crop. The mask changes across the loop.',
    erase:'Erase inside the outlined crop. Each mask needs at least one pixel.'
  }[$('tool').value]
}
function inspector(s,l,scene){
  if(l.joints){
    const j=joint(s),p=part(s)
    options('joint',l.joints,j.id)
    options('parent',j.parent?l.joints.slice(0,l.joints.indexOf(j)):[{id:'None'}],j.parent??'None')
    $('parent').disabled=!j.parent
    options('clock',scene.clocks,l.clock)
    options('part',l.parts,p.id)
    options('owner',l.joints,p.joint)
    $('removePart').disabled=l.parts.length===1
    $('removeJoint').disabled=!j.parent||l.joints.some(child=>child.parent===j.id)
    $('cut').disabled=count(s)===1
    $('hold').disabled=count(s)>=MAX_POSES
    $('links').replaceChildren()
    for(const k of s.doc.links.filter(k=>k.source===l.id)){
      const row=document.createElement('div'), label=document.createElement('span'), b=document.createElement('button')
      row.className='row'
      label.textContent=k.target+' · '+k.mode+' ('+k.dx+', '+k.dy+')'
      b.textContent='Detach'
      b.onclick=()=>update(s=>{s.doc.links=s.doc.links.filter(a=>a.target!==k.target)})
      row.append(label,b)
      $('links').append(row)
    }
  }
}

function timeline(){
  const s=state,l=layer(s),i=s.i
  const rows=l.joints?contacts(l):[]
  const slips=rows.flatMap(r=>r.gaps.flatMap((gap,index)=>gap?[{id:r.id,index,gap}]:[])).sort((a,b)=>a.index-b.index)
  const here=rows.find(r=>r.id===s.joint)
  const line=$('timeline')
  line.replaceChildren()
  if(l.joints){
    const [x,y,t]=joint(s).path[i]
    $('x').value=x;$('y').value=y;$('turn').selectedIndex=t
    $('px').value=joint(s).pivot[0];$('py').value=joint(s).pivot[1]
    for(let n=0;n<count(s);n++){
      const b=document.createElement('button'),bad=slips.filter(a=>a.index===n)
      b.textContent=(n+1)+(bad.length?' !':'')
      b.title=bad.map(a=>a.id+' '+a.gap.toFixed(2)+' px').join(', ')||'Pose '+(n+1)
      if(bad.length)b.className='slip'
      b.setAttribute('aria-current',n===i)
      b.onclick=()=>attempt(()=>seek(n))
      line.append(b)
    }
    const active=line.children[i]
    if(active.offsetLeft-line.offsetLeft<line.scrollLeft||active.offsetLeft-line.offsetLeft+active.offsetWidth>line.scrollLeft+line.clientWidth)
      line.scrollLeft=active.offsetLeft-line.offsetLeft-line.clientWidth/2
  }
  $('position').textContent=l.joints?'Pose '+(i+1)+' / '+count(s):'Still preview'
  $('status').className=slips.length?'warn':''
  $('status').textContent=!rows.length?'No child joints':(slips.length?slips.length+' slip'+(slips.length===1?'':'s')+' in loop':'Pins aligned')+
    (here?' · now '+here.id+' '+here.gaps[i].toFixed(2)+' px':'')
  $('support').textContent=rows.flatMap(r=>r.bare.length?[r.id+' socket lacks ink on '+r.bare.join(', ')+'.']:[]).join(' ')
  $('support').className='warn'
  $('jump').disabled=!slips.length
  $('snap').disabled=!here?.gaps[i]
  $('pin').disabled=!here?.gaps.some(Boolean)
  click('jump',()=>{
    const a=slips.find(a=>a.index>i)??slips[0]
    state.joint=a.id;state.i=a.index;draw()
  })
}

function paint(s){
  const l=layer(s),scene=s.doc.scene,w=scene.width,h=scene.height
  const render=i=>renderValidated(scene,Object.fromEntries(scene.clocks.map(c=>[c.id,c.id===l.clock?[i,count(s)]:[0,1]])),$('solo').checked?l.id:null)
  const pixels=render(s.i)
  if($('onion').checked&&l.joints){
    const prev=render((s.i+count(s)-1)%count(s))
    for(let i=0;i<pixels.length;i+=4)if(prev[i+3]){
      for(let c=0;c<3;c++)pixels[i+c]=Math.round((pixels[i+c]*3+prev[i+c])/4)
      pixels[i+3]=Math.max(pixels[i+3],64)
    }
  }
  canvas.width=w;canvas.height=h
  const view=$('view')
  const fit=Math.min(view.clientWidth,parseFloat(getComputedStyle(view).maxHeight)*w/h)
  $('stage').style.width=fit*$('zoom').value+'px'
  ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels),w,h),0,0)
  svg.setAttribute('viewBox','-0.5 -0.5 '+w+' '+h)
  svg.replaceChildren()
  if(!l.joints)return
  const tree=frames(l,s.i),unit=w/canvas.clientWidth
  function mark(tag,attrs){
    const node=document.createElementNS(svg.namespaceURI,tag)
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v)
    svg.append(node)
  }
  function line(points,color,width=2){
    mark('polyline',{points:points.join(' '),fill:'none',stroke:color,'stroke-width':unit*width})
  }
  if(['paint','erase'].includes($('tool').value)){
    const p=part(s),[x,y,a,b]=p.rect,t=tree.get(p.joint)
    line([[x,y],[x+a,y],[x+a,y+b],[x,y+b],[x,y]].map(([u,v])=>t.point([u-.5,v-.5])),'#ffec70')
    return
  }
  if(preview){
    const path=preview.path
    line([...path,path[0]],'#ff9258',3)
    const [cx,cy]=path[s.i]
    mark('circle',{cx,cy,r:11*unit,fill:'none',stroke:'#ff9258','stroke-width':3*unit})
  }
  if(!$('show').checked)return
  const path=joint(s).path.map((_,i)=>frames(l,i).get(s.joint).pin)
  line([...path,path[0]],'#fff9cd',1.5)
  for(const j of l.joints){
    const {pin,anchor}=tree.get(j.id)
    if(j.parent){
      line([tree.get(j.parent).pin,anchor],'#7bf8db')
      if(String(pin)!==String(anchor)){
        line([anchor,pin],'#ff5531',4)
        mark('circle',{cx:anchor[0],cy:anchor[1],r:4*unit,fill:'#ff5531'})
      }
    }
    mark('circle',{cx:pin[0],cy:pin[1],r:(s.joint===j.id?8:5)*unit,stroke:'#19202a',
      'stroke-width':2*unit,fill:s.joint===j.id?'#ffec70':'#7bf8db','data-joint':j.id})
  }
}

function seek(i){
  state.i=(i+count(state))%count(state)
  timeline()
  paint(state)
}
click('back',()=>seek(state.i-1))
click('next',()=>seek(state.i+1))
$('play').onclick=()=>{
  if(timer)return stop()
  $('play').textContent='Pause'
  timer=setInterval(()=>seek(state.i+1),1000/Number($('rate').value))
}
$('rate').onchange=stop
for(const id of ['show','solo','zoom','onion','tool'])$(id).onchange=()=>attempt(draw)
$('layer').onchange=e=>attempt(()=>{
  select(state,state.doc.scene.layers.find(l=>l.id===e.target.value));draw()
})
$('joint').onchange=e=>attempt(()=>{state.joint=e.target.value;draw()})
$('part').onchange=e=>attempt(()=>{state.part=e.target.value;draw()})
const num=id=>$(id).valueAsNumber
for(const [n,id] of ['x','y','turn'].entries())
  $(id).onchange=()=>update((s,l,i)=>joint(s).path[i][n]=n===2?$('turn').selectedIndex:num(id))
for(const [n,id] of ['px','py'].entries())
  $(id).onchange=()=>update(s=>joint(s).pivot[n]=num(id))
$('parent').onchange=e=>update(s=>joint(s).parent=e.target.value)
$('owner').onchange=e=>update(s=>part(s).joint=e.target.value)
$('clock').onchange=e=>update((s,l)=>l.clock=e.target.value)
$('convert').onclick=()=>update((s,l)=>{convert(s.doc.scene,l);select(s,l)})
$('add').onclick=()=>update((s,l)=>{
  const id=unique(l.joints,'joint')
  l.joints.push({id,parent:s.joint,pivot:[...joint(s).pivot],path:joint(s).path.map(()=>[0,0,0])})
  s.joint=id
})
$('removeJoint').onclick=()=>update((s,l)=>{
  const parent=joint(s).parent
  for(const p of l.parts)if(p.joint===s.joint)p.joint=parent
  l.joints=l.joints.filter(j=>j.id!==s.joint)
  s.joint=parent
})
$('newPart').onclick=()=>update((s,l)=>{
  const [,,w,h]=l.rect,[x,y]=joint(s).pivot
  const mask=new Uint8Array(w*h)
  mask[y*w+x]=255
  s.part=unique(l.parts,'part')
  l.parts.push({id:s.part,joint:s.joint,rect:[0,0,w,h],coverage:encode(mask)})
  $('tool').value='paint'
})
$('removePart').onclick=()=>update((s,l)=>{
  l.parts=l.parts.filter(p=>p.id!==s.part)
  s.part=l.parts[0].id
})
$('hold').onclick=()=>update((s,l,i)=>{
  for(const j of l.joints)j.path.splice(i+1,0,[...j.path[i]])
  s.i++
})
$('cut').onclick=()=>update((s,l,i)=>{
  for(const j of l.joints)j.path.splice(i,1)
  s.i=Math.min(i,count(s)-1)
})
$('earlier').onclick=()=>update(s=>{const a=joint(s).path;a.push(a.shift())})
$('later').onclick=()=>update(s=>{const a=joint(s).path;a.unshift(a.pop())})
$('snap').onclick=()=>update((s,l,i)=>joint(s).path[i].fill(0,0,2))
$('pin').onclick=()=>update(s=>joint(s).path.forEach(p=>p.fill(0,0,2)))
click('read',()=>{
  clearPreview()
  $('points').value=JSON.stringify(joint(state).path.map((_,i)=>frames(layer(state),i).get(state.joint).pin))
  paint(state)
})
function fit(s,l){
  joint(s).path=track(l,joint(s),JSON.parse($('points').value),1-num('stiff')/100)
}
$('apply').onclick=()=>update(fit)
for(const id of ['points','stiff'])$(id).oninput=()=>{clearPreview();paint(state)}
click('compare',()=>{
  const draft=change(fit)
  const path=joint(draft).path.map((_,i)=>frames(layer(draft),i).get(draft.joint).pin)
  const delta=path.map(([x,y],i)=>{
    const [u,v]=frames(layer(state),i).get(state.joint).pin
    return Math.hypot(x-u,y-v)
  })
  const max=Math.max(...delta)
  const [x,y]=path[0], [u,v]=path.at(-1)
  preview={path}
  $('comparison').textContent='Orange track · largest shift '+max.toFixed(2)+' px at pose '+(delta.indexOf(max)+1)+
    ' · last to first '+Math.hypot(x-u,y-v).toFixed(2)+' px'
  $('tool').value='move'
  hint(layer(state))
  paint(state)
})
$('link').onclick=()=>update((s,l)=>{
  const layers=s.doc.scene.layers
  const link={source:l.id,target:unique(layers,'copy'),mode:$('mode').value,color:$('color').value,dx:num('dx'),dy:num('dy')}
  layers.splice(layers.indexOf(l),0,linked(l,link))
  s.doc.links.push(link)
})

function pixel(e){
  const r=canvas.getBoundingClientRect()
  return [Math.floor((e.clientX-r.left)*canvas.width/r.width),Math.floor((e.clientY-r.top)*canvas.height/r.height)]
}
function motion(e){
  if(e.pointerId!==drag?.id)return
  const {start,tool}=drag,point=pixel(e)
  try{
    let last
    const draft=change((s,l,i)=>{
      const f=frames(l,i)
      if(tool==='move'){
        const [dx,dy]=f.get(s.joint).offset(point), [ox,oy]=f.get(s.joint).offset(start)
        joint(s).path[i][0]+=dx-ox
        joint(s).path[i][1]+=dy-oy
      }else if(tool==='pivot'){
        joint(s).pivot=f.get(s.joint).local(point)
      }else{
        const p=part(s),[x,y,w,h]=p.rect,bytes=decodeCoverage(p.coverage,w,h)
        const [a,b]=f.get(p.joint).local(point)
        if(a<x||a>=x+w||b<y||b>=y+h)throw Error('Outside the selected part. Paint inside the yellow outline.')
        const [u,v]=drag.last??[a,b], steps=Math.max(1,Math.abs(a-u),Math.abs(b-v))
        for(let n=1;n<=steps;n++){
          const col=Math.round(u+(a-u)*n/steps), row=Math.round(v+(b-v)*n/steps)
          bytes[(row-y)*w+col-x]=tool==='paint'?255:0
        }
        p.coverage=encode(bytes)
        last=[a,b]
      }
    },tool==='paint'||tool==='erase'?drag.draft??state:state)
    drag.last=last
    drag.draft=draft
    $('error').textContent=''
    paint(draft)
  }catch(err){
    $('error').textContent=err.message
    if(tool==='move'||tool==='pivot'){drag.draft=null;paint(state)}
  }
}
svg.onpointerdown=e=>{
  if(!layer(state).joints||e.button!==0||drag)return
  stop()
  const tool=$('tool').value
  if(e.target.dataset.joint&&tool==='move'){state.joint=e.target.dataset.joint;draw()}
  drag={id:e.pointerId,start:pixel(e),tool}
  svg.setPointerCapture(e.pointerId)
  if(tool!=='move')motion(e)
}
svg.onpointermove=motion
svg.onpointerup=e=>{
  if(drag?.id!==e.pointerId)return
  if(drag.draft)commit(drag.draft)
  drag=null
}
svg.onpointercancel=()=>{drag=null;draw()}
window.onresize=()=>paint(state)
window.onkeydown=e=>{
  if($('review').open||$('pinsDialog').open||drag||e.target.matches('input,textarea,select')||!layer(state).joints)return
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){
    e.preventDefault();$(e.shiftKey?'redo':'undo').click();return
  }
  const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
  if(!delta)return
  e.preventDefault()
  update((s,l,i)=>{
    const f=frames(l,i).get(s.joint)
    const [x,y]=f.offset(f.pin.map((v,k)=>v+delta[k]))
    joint(s).path[i].splice(0,2,x,y)
  })
}
open(dusk())
// The editor is ready with its example before a sent scene replaces it.
let savedAt=past.length,savedState=state
for(const id of ['save','export'])$(id).addEventListener('click',()=>{savedState=state})
studio('joints',{unsaved:()=>state!==savedState&&past.length>0})
$('to-editor').onclick=async()=>{
  $('error').textContent=''
  try{await send('editor',state.doc.scene.id,()=>pack(state.doc.scene))}catch(e){$('error').textContent=e.message}
}
try{
  const incoming=await receive()
  if(incoming){
    const data=await readArtwork(incoming.bytes)
    attempt(()=>open(data))
    savedState=state
  }
}catch(e){$('error').textContent=e.message}
