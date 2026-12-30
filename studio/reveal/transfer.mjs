// Merge in mask coordinates. Never infer identity from a similar silhouette.
import {isDeepStrictEqual} from 'node:util'
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {archive,replay} from './gestures.mjs'
import {authoredLinks} from './revision.mjs'
import {compareEditions,compileEdition} from './editions.mjs'
import {validate} from '../../experiments/living/validate.mjs'
import {createHistory} from '../../experiments/living/edit.mjs'
import {pack} from '../../experiments/living/bundle.mjs'
import {offline} from '../../sdk/offline.mjs'
import {openEdition} from '../../sdk/request.mjs'
import {openMedia} from '../../sdk/media/index.mjs'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'

const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const bytes=layer=>Buffer.from(layer.coverage,'base64')
const names=scene=>scene.layers.map(l=>l.id)
const limit=1<<20
function read(path,max=limit){
  if(statSync(path).size>max)throw Error('Oversized transfer input')
  return readFileSync(path)
}

function touchedCells(scene,gestures){
  const layers=names(scene),touched=new Map()
  for(const [id,points] of gestures){
    const i=layers.indexOf(id)
    if(!touched.has(i))touched.set(i,new Set())
    const indices=touched.get(i),width=scene.layers[i].rect[2]
    for(let k=0;k<points.length;k+=2)indices.add(points[k]+width*points[k+1])
  }
  return touched
}

function registrations(entries=[],old,touched){
  if(!Array.isArray(entries))throw Error('Invalid mask registration')
  const offsets=new Map()
  for(const entry of entries){
    if(!Array.isArray(entry)||entry.length!==3||!entry.slice(1).every(Number.isSafeInteger))
      throw Error('Expected mask registration [layer, dx, dy]')
    const i=old.indexOf(entry[0])
    if(!touched.has(i)||offsets.has(i))throw Error('Unknown or duplicate mask registration')
    offsets.set(i,entry.slice(1))
  }
  return offsets
}

function enlarged(layer,ink,extras){
  const [x,y,w,h]=layer.rect
  let left=0,top=0,right=w,bottom=h
  for(const [u,v] of extras){
    left=Math.min(left,u)
    top=Math.min(top,v)
    right=Math.max(right,u+1)
    bottom=Math.max(bottom,v+1)
  }
  const width=right-left,height=bottom-top
  const pixels=Buffer.alloc(width*height)
  for(let j=0;j<h;j++)ink.copy(pixels,(j-top)*width-left,j*w,(j+1)*w)
  for(const [u,v] of extras)pixels[(v-top)*width+u-left]=255
  return {rect:[x+left,y+top,width,height],coverage:pixels.toString('base64')}
}

export async function transfer(data,revision,review,other){
  const {source,gestures}=data
  const {current}=replay(source,gestures)
  const base=source.scene,target=revision.scene
  validate(target)
  if(base.width!==target.width||base.height!==target.height)throw Error('Different painting dimensions')
  const old=names(base),next=names(target)
  const links=new Map(authoredLinks(old,next,revision.layerLinks))
  const touched=touchedCells(base,gestures)
  const offsets=registrations(revision.maskOffsets,old,touched)
  let second,otherCells
  if(other!==undefined){
    if(!isDeepStrictEqual(other.source?.scene,base))throw Error('Journals need the same scene fork')
    second=replay(other.source,other.gestures).current.scene
    otherCells=touchedCells(base,other.gestures)
  }
  const identity=digest(second?[data,revision,other]:[data,revision])
  if(review!==undefined&&(review?.identity!==identity||!Array.isArray(review.conflicts)))throw Error('Stale transfer review')
  const history=createHistory(target),claimed=new Set(),masks=[],conflicts=[],patches=[]
  function decide(cell,allowed){
    const decision=review?.conflicts[conflicts.length]
    if(review&&(!decision||Object.keys(cell).some(key=>cell[key]!==decision[key])||
      !(decision.choice===null||allowed.includes(decision.choice))))throw Error('Invalid overlap decision')
    const choice=decision?.choice??null
    conflicts.push({...cell,choice})
    return choice
  }
  for(const [i,indices] of touched){
    const j=links.get(i)??next.indexOf(old[i])
    const a=base.layers[i],b=target.layers[j]
    const [,,aw,ah]=a.rect
    if(!b?.coverage||a.kind!==b.kind||(!offsets.has(i)&&(aw!==b.rect[2]||ah!==b.rect[3])))
      throw Error('Expected matching mask kind and local dimensions or explicit registration for '+old[i])
    if(claimed.has(j)||(!links.has(i)&&[...links.values()].includes(j)))
      throw Error('Ambiguous target mask '+b.id)
    claimed.add(j)
    const [bx,by,w,h]=b.rect,[ox,oy]=offsets.get(i)??[0,0]
    if(ox>=w||oy>=h||ox<=-aw||oy<=-ah)throw Error('Mask registration has no overlap')
    const ancestor=bytes(a),painted=bytes(current.scene.layers[i]),ink=bytes(b)
    const expected=second&&bytes(second.layers[i])
    const returned=otherCells?.get(i)
    const row={from:a.id,to:b.id,dx:bx-a.rect[0],dy:by-a.rect[1],
      applied:0,independent:0,agreed:0,restored:0}
    if(offsets.has(i))Object.assign(row,{offset:[ox,oy],clipped:0,extended:0})
    // The full path fits iff every axis fits at both extrema.
    let left=0,top=0,right=0,bottom=0
    for(const [dx,dy] of b.path??[]){
      left=Math.min(left,dx)
      top=Math.min(top,dy)
      right=Math.max(right,dx)
      bottom=Math.max(bottom,dy)
    }
    const extras=[]
    for(let k=0;k<ancestor.length;k++){
      const x=k%aw+ox,y=Math.floor(k/aw)+oy
      if(x<0||y<0||x>=w||y>=h){
        if(!indices.has(k))continue
        row.clipped++
        const extendable=!!painted[k]&&bx+x+left>=0&&by+y+top>=0&&
          bx+x+right<target.width&&by+y+bottom<target.height
        const choice=decide({layer:b.id,x,y,painted:painted[k],revision:null,clipped:true,extendable},
          extendable?['omit','extend']:['omit'])
        if(choice==='extend'){extras.push([x,y]);row.extended++}
        continue
      }
      const at=y*w+x
      if(expected&&expected[k]!==ink[at])throw Error('Revised journal disagrees with registered coverage of '+b.id)
      const revised=ancestor[k]!==ink[at]||returned?.has(k)
      if(!indices.has(k)){
        if(revised)row.independent++
        continue
      }
      if(revised){
        if(ink[at]===painted[k]){row.agreed++;continue}
        const choice=decide({layer:b.id,x,y,painted:painted[k],revision:ink[at]},['painted','revision'])
        if(choice!=='painted')continue
        if(ancestor[k]===painted[k])row.restored++
      }
      if(ink[at]!==painted[k])row.applied++
      ink[at]=painted[k]
    }
    masks.push(row)
    if(extras.length){
      const patch=enlarged(b,ink,extras)
      row.outputOffset=[ox+bx-patch.rect[0],oy+by-patch.rect[1]]
      patches.push([b.id,patch])
    }else if(row.applied)patches.push([b.id,{coverage:ink.toString('base64')}])
  }
  if(review&&review.conflicts.length!==conflicts.length)throw Error('Unexpected overlap decision')
  const report={identity,masks,conflicts}
  if(conflicts.some(c=>!c.choice)){
    const unresolved=new Set(conflicts.map(c=>c.layer))
    const planes=masks.filter(m=>unresolved.has(m.to)).map(({from,to,dx,dy})=>{
      const a=current.scene.layers[old.indexOf(from)],b=target.layers[next.indexOf(to)]
      const [ox,oy]=offsets.get(old.indexOf(from))??[0,0]
      return {id:to,ox,oy,aw:a.rect[2],ah:a.rect[3],w:b.rect[2],h:b.rect[3],dx,dy,painted:a.coverage,revision:b.coverage}
    })
    const payload=JSON.stringify({report,planes}).replaceAll('<','\\u003c')
    const html=readFileSync(new URL('./transfer.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload)
    return {report,html}
  }
  for(const [id,patch] of patches)history.apply(id,patch)
  if(history.stats.dropped)throw Error('Transfer exceeds the undo budget')
  const corrected={scene:history.scene,drivers:revision.drivers,layerLinks:revision.layerLinks}
  if(Buffer.byteLength(JSON.stringify(corrected))>limit)throw Error('Corrected edition exceeds 1 MiB')
  return {report,corrected,checkpoint:await history.checkpoint(),
    painted:{scene:current.scene,drivers:data.drivers??current.drivers}}
}

const life=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
async function origin(input,id,wire,request){
  const layer=input.scene.layers.find(l=>l.id===id)
  const [x,y]=layer.rect
  if(!layer.path)return [x,y]
  const {bytes,clocks}=await openMedia(wire)
  const program=await openProgram(life,bytes)
  const i=input.drivers.findIndex(d=>d.id===layer.clock)
  const [m,s,o]=program.schedule[i].map(BigInt)
  const [n,d]=request.phases?.[clocks[i]]?.map(BigInt)??[(request.sample*s+o)%m,m]
  const [dx,dy]=layer.path[Number(n*BigInt(layer.path.length)/d)]
  return [x+dx,y+dy]
}

export async function follow(result,wires,record,subject){
  const {painted,corrected,report}=result
  const link=report.masks.find(m=>m.from===subject)
  if(!link)throw Error('Select an earlier touched mask')
  const earlier=await openEdition(wires[0],{life})
  let later,view
  try{
    later=await openEdition(wires[1],{life})
    const request=earlier.restore(record)
    const phases=Object.create(null)
    for(const [name,value] of Object.entries(request.phases??{})){
      const id=painted.drivers[earlier.info.clocks.indexOf(name)].id
      const j=corrected.drivers.findIndex(d=>d.id===id)
      if(j<0)throw Error('Missing held driver '+id)
      phases[later.info.clocks[j]]=value
    }
    const [a,b]=await origin(painted,link.from,wires[0],request)
    const [revisedX,revisedY]=await origin(corrected,link.to,wires[1],{...request,phases})
    const [ox,oy]=link.outputOffset??link.offset??[0,0]
    const c=revisedX+ox,d=revisedY+oy,v=request.viewport
    const x=Math.max(0,Math.min(later.info.width-v.width,v.x+c-a))
    const y=Math.max(0,Math.min(later.info.height-v.height,v.y+d-b))
    const saved=later.save({...request,phases,viewport:{...v,x,y}})
    view=await later.createRenderer()
    const restored=later.restore(saved)
    const pixels=view.draw(restored)
    return {saved,frame:{subject,dx:c-a,dy:d-b,x,y,events:view.events(restored),
      rgbaSHA256:createHash('sha256').update(pixels).digest('hex')}}
  }finally{view?.close();later?.close();earlier.close()}
}

// Align both crops in world space before comparing. Empty padding cannot
// count as a brush correction, including when a clipped mark was extended.
export function changedCells(revision,corrected){
  const marks=[]
  for(const [layer,b] of corrected.scene.layers.entries()){
    const a=revision.scene.layers[layer]
    if(a.coverage===b.coverage&&a.rect.every((n,i)=>n===b.rect[i]))continue
    const [x,y,w]=b.rect,[left,top,width,height]=a.rect
    const before=bytes(a),after=bytes(b),points=[]
    for(let i=0;i<after.length;i++){
      const u=x+i%w,v=y+Math.floor(i/w)
      const was=u<left||v<top||u>=left+width||v>=top+height?0:before[u-left+(v-top)*width]
      if(was!==after[i])points.push([u,v,after[i]===255])
    }
    if(points.length)marks.push({layer,path:b.path??[[0,0]],points})
  }
  return marks
}

async function visibility(revision,corrected,wire,request){
  const marks=changedCells(revision,corrected)
  if(!marks.length)return
  const local=file=>readFileSync(new URL(file,import.meta.url))
  const baseline=await compileEdition(revision)
  const data={marks,names:names(corrected.scene),wasm:life.toString('base64'),
    wires:[baseline,wire].map(w=>Buffer.from(w).toString('base64')),
    request:request&&Buffer.from(request).toString('base64')}
  return local('visibility.html').toString()
    .replace('MEDIA_MODULE',()=>local('../../sdk/media/index.mjs').toString('base64'))
    .replace('RECORD_MODULE',()=>local('../../sdk/media/record.mjs').toString('base64'))
    .replace('VISIBILITY_MODULE',()=>local('visibility.mjs').toString('base64'))
    .replace('PROGRAM_MODULE',()=>local('../../experiments/living/lifeblood/program.mjs').toString('base64'))
    .replace('/*DATA*/',()=>JSON.stringify(data).replaceAll('<','\\u003c'))
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [dir,journal,source,...args]=process.argv.slice(2)
  const other=args.at(-2)==='--revision-journal'?archive(args.splice(-2)[1]):undefined
  if(!source||![0,1,3].includes(args.length))throw Error(
    'transfer.mjs NEW_DIR gestures.json revision.json [review.json|- [painted.pr MASK]] [--revision-journal OTHER.json]')
  const revision=JSON.parse(read(source))
  const review=args[0]&&args[0]!=='-'?JSON.parse(read(args[0],4*limit)):undefined
  const result=await transfer(archive(journal),revision,review,other)
  const {report,corrected,checkpoint,painted}=result
  mkdirSync(dir,{mode:0o700})
  try{
    const save=(file,value)=>writeFileSync(join(dir,file),value,{flag:'wx'})
    if(result.html)save('review.html',result.html)
    if(corrected){
      const wires=await compareEditions(join(dir,'compare.html'),[painted,corrected])
      save('painted.pp',wires[0])
      save('corrected.pp',wires[1])
      save('corrected.json',JSON.stringify(corrected))
      save('revision.json',await pack(revision.scene))
      save('corrected.edits',checkpoint)
      let request
      if(args[1]){
        const {saved,frame}=await follow(result,wires,read(args[1],3632),args[2])
        request=saved
        save('corrected.pr',saved)
        report.frame=frame
      }
      save('corrected.html',await offline(wires[1],request))
      const preview=await visibility(revision,corrected,wires[1],request)
      if(preview)save('visibility.html',preview)
    }
    save('review.json',JSON.stringify(report,null,2))
    console.log(corrected?'Compiled corrected edition':report.conflicts.filter(c=>!c.choice).length+' unresolved cells')
  }catch(e){rmSync(dir,{recursive:true,force:true});throw e}
}
