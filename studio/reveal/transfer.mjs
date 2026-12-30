// Merge in mask coordinates. Never infer identity from a similar silhouette.
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {archive,replay} from './gestures.mjs'
import {authoredLinks} from './revision.mjs'
import {compareEditions} from './editions.mjs'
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

export async function transfer(data,revision,review){
  const {source,gestures}=data
  const {current}=replay(source,gestures)
  if(review===null)throw Error('Invalid review')
  const base=source.scene,target=revision.scene
  validate(target)
  if(base.width!==target.width||base.height!==target.height)throw Error('Different painting dimensions')
  const old=names(base),next=names(target)
  const links=new Map(authoredLinks(old,next,revision.layerLinks))
  const touched=new Map()
  for(const [id,points] of gestures){
    const i=old.indexOf(id)
    if(!touched.has(i))touched.set(i,new Set())
    const indices=touched.get(i),width=base.layers[i].rect[2]
    for(let k=0;k<points.length;k+=2)indices.add(points[k]+width*points[k+1])
  }
  const identity=digest([data,revision])
  if(review&&(review.identity!==identity||!Array.isArray(review.conflicts)))throw Error('Stale transfer review')
  const history=createHistory(target),claimed=new Set(),masks=[],conflicts=[],patches=[]
  for(const [i,indices] of touched){
    const j=links.get(i)??next.indexOf(old[i])
    const a=base.layers[i],b=target.layers[j]
    if(!b?.coverage||a.kind!==b.kind||a.rect[2]!==b.rect[2]||a.rect[3]!==b.rect[3])
      throw Error('Expected matching mask kind and local dimensions for '+old[i])
    if(claimed.has(j)||(!links.has(i)&&[...links.values()].includes(j)))
      throw Error('Ambiguous target mask '+b.id)
    claimed.add(j)
    const ancestor=bytes(a),painted=bytes(current.scene.layers[i]),ink=bytes(b)
    const row={from:a.id,to:b.id,dx:b.rect[0]-a.rect[0],dy:b.rect[1]-a.rect[1],
      applied:0,independent:0,agreed:0,restored:0}
    for(let k=0;k<ink.length;k++){
      if(!indices.has(k)){
        if(ancestor[k]!==ink[k])row.independent++
        continue
      }
      if(ancestor[k]!==ink[k]){
        if(ink[k]===painted[k]){row.agreed++;continue}
        // A return to the fork is still an explicit stroke in the journal.
        const cell={layer:b.id,x:k%b.rect[2],y:Math.floor(k/b.rect[2]),
          painted:painted[k],revision:ink[k]}
        const decision=review?.conflicts[conflicts.length]
        if(review&&(!decision||Object.keys(cell).some(key=>cell[key]!==decision[key])||
          ![null,'painted','revision'].includes(decision.choice)))throw Error('Invalid overlap decision')
        const choice=decision?.choice??null
        conflicts.push({...cell,choice})
        if(choice!=='painted')continue
        row.restored++
      }
      if(ink[k]!==painted[k])row.applied++
      ink[k]=painted[k]
    }
    masks.push(row)
    if(row.applied)patches.push([b.id,{coverage:ink.toString('base64')}])
  }
  if(review&&review.conflicts.length!==conflicts.length)throw Error('Unexpected overlap decision')
  const report={identity,masks,conflicts}
  if(conflicts.some(c=>!c.choice)){
    const unresolved=new Set(conflicts.map(c=>c.layer))
    const planes=masks.filter(m=>unresolved.has(m.to)).map(({from,to,dx,dy})=>{
      const a=current.scene.layers[old.indexOf(from)],b=target.layers[next.indexOf(to)]
      return {id:to,w:b.rect[2],h:b.rect[3],dx,dy,painted:a.coverage,revision:b.coverage}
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
    const [c,d]=await origin(corrected,link.to,wires[1],{...request,phases})
    const v=request.viewport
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

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [dir,journal,source,...args]=process.argv.slice(2)
  if(!source||![0,1,3].includes(args.length))throw Error(
    'transfer.mjs NEW_DIR gestures.json revision.json [review.json|- [painted.pr MASK]]')
  const revision=JSON.parse(read(source))
  const review=args[0]&&args[0]!=='-'?JSON.parse(read(args[0],4*limit)):undefined
  const result=await transfer(archive(journal),revision,review)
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
    }
    save('review.json',JSON.stringify(report,null,2))
    console.log(corrected?'Compiled corrected edition':report.conflicts.filter(c=>!c.choice).length+' unresolved cells')
  }catch(e){rmSync(dir,{recursive:true,force:true});throw e}
}
