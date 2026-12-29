// A gesture archive holds ordered mask toggles and the timing that followed.
// Reconstruct the compiler inputs from the untouched source on each recovery.
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {isDeepStrictEqual as same} from 'node:util'
import {stroke,isolateMark} from './mark.mjs'
import {createHistory} from '../../experiments/living/edit.mjs'
import {driversFor} from '../../experiments/living/drivers.mjs'
import {pack,unpack} from '../../experiments/living/bundle.mjs'

const limit=1<<20
const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
function read(path,max=limit){
  if(statSync(path).size>max)throw Error('Oversized gesture input')
  return JSON.parse(readFileSync(path,'utf8'))
}
export function archive(path){
  const {payload,sha256}=read(path,4*limit)
  if(payload?.version!=='brush/1'||digest(payload)!==sha256)throw Error('Damaged gesture archive')
  return payload
}
// A saved branch knows its own edit boundaries. Walk only the applied
// prefix. Never invent strokes for a discarded undo tail or a mixed edit.
export async function capture(source,text){
  const history=createHistory(source.scene)
  await history.recover(text)
  if(history.stats.dropped||history.unresolved.length)throw Error('Use a complete, resolved brush history')
  const rows=[]
  while(history.stats.undo){
    const scene=history.scene
    const earlier=history.undo()
    const mark=isolateMark({...source,scene:earlier},{...source,scene})
    if(!mark)throw Error('Branch includes an edit outside mask coverage')
    const layer=scene.layers[mark.layer],width=layer.rect[2]
    const before=Buffer.from(earlier.layers[mark.layer].coverage,'base64')
    const after=Buffer.from(layer.coverage,'base64')
    const points=[]
    for(let i=0;i<before.length;i++)if(before[i]!==after[i])points.push(i%width,Math.floor(i/width))
    rows.push([mark.id,points])
  }
  return rows.reverse()
}

export function replay(source,gestures){
  if(!Array.isArray(gestures)||!gestures.length||gestures.length>128)
    throw Error('Expected 1–128 gestures')
  const history=createHistory(source.scene)
  const steps=[],last=new Map()
  let count=0,current=source
  for(const gesture of gestures){
    if(!Array.isArray(gesture)||gesture.length!==2||!Array.isArray(gesture[1]))
      throw Error('Expected [layer, [x, y, ...]]')
    const [id,points]=gesture
    count+=points.length/2
    if(count>16384)throw Error('Gesture review exceeds 16384 brush points')
    const next=stroke(current,id,points)
    const layer=current.scene.layers.findIndex(l=>l.id===id)
    const {rect:[x,y,w]}=current.scene.layers[layer]
    const distinct=new Set()
    for(let i=0;i<points.length;i+=2)distinct.add(points[i]+w*points[i+1])
    const cells=[]
    for(const index of distinct){
      const key=layer+'/'+index
      const cell=[x+index%w,y+Math.floor(index/w),true]
      if(last.has(key)){
        // Two toggles of one local mask cell cancel even after it moves.
        last.get(key)[2]=false
        cell[2]=false
        last.delete(key)
      }else last.set(key,cell)
      cells.push(cell)
    }
    history.apply(id,{coverage:next.scene.layers[layer].coverage})
    steps.push({layer,id,cells,next})
    current=next
  }
  return {steps,current,history}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [dir,mode,path,...args]=process.argv.slice(2)
  if(!path||!['start','resume','capture'].includes(mode))throw Error(
    'gestures.mjs NEW_DIR start SOURCE.json STROKES.json | NEW_DIR capture ORIGINAL.json BRANCH.edits | NEW_DIR resume ARCHIVE.json [MORE.json] [--retime SOURCE.json]')
  const data=mode==='resume'?archive(path):{version:'brush/1',source:read(path),gestures:[]}
  if(mode==='capture'){
    if(data.source.v!==undefined||data.source.sha256!==undefined){
      const scene=await unpack(readFileSync(path))
      data.source={scene,drivers:driversFor(scene)}
    }
    const branch=args.shift()
    if(!branch||statSync(branch).size>limit)throw Error('Expected branch up to 1 MiB')
    data.gestures=await capture(data.source,readFileSync(branch,'utf8'))
  }
  if(args.length&&args[0]!=='--retime'){
    const more=read(args.shift())
    if(!Array.isArray(more))throw Error('Expected an array of gestures')
    data.gestures=data.gestures.concat(more)
  }
  const {current,history}=replay(data.source,data.gestures)
  if(args.length){
    if(args.length!==2||args[0]!=='--retime')throw Error('Expected --retime SOURCE.json')
    const revised=read(args[1])
    if(!same(current.scene,revised.scene)||!Array.isArray(revised.drivers))
      throw Error('Retiming requires the exact painted scene')
    data.drivers=revised.drivers
  }
  const before={scene:data.source.scene,drivers:data.source.drivers}
  const after={scene:current.scene,drivers:data.drivers??current.drivers}
  const saved=JSON.stringify({payload:data,sha256:digest(data)})
  if(Buffer.byteLength(saved)>4*limit)throw Error('Archive exceeds 4 MiB')
  mkdirSync(dir,{mode:0o700})
  try{
    const save=(name,body)=>writeFileSync(join(dir,name),body,{flag:'wx'})
    save('gestures.json',saved)
    save('original.json',await pack(before.scene))
    save('current.edits',await history.checkpoint())
    save('before.json',JSON.stringify(before))
    save('current.json',JSON.stringify(after))
    execFileSync(process.execPath,[fileURLToPath(new URL('./editions.mjs',import.meta.url)),
      ...['compare.html','before.json','current.json','gestures.json'].map(n=>join(dir,n))],{stdio:'inherit'})
    console.log(data.gestures.length,'gestures ·',history.stats.undo,'undo steps retained by the editor')
  }catch(error){rmSync(dir,{recursive:true,force:true});throw error}
}
