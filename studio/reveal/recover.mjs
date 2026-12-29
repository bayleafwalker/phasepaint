// Local author archive. Rebuild the review from its original inputs on every open.
import {createHistory} from '../../experiments/living/edit.mjs'
import {pack,unpack} from '../../experiments/living/bundle.mjs'
import {driversFor} from '../../experiments/living/drivers.mjs'
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'

const limit=1048576
const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
const check=(condition,message)=>{if(!condition)throw Error(message)}
function read(path,max=limit){
  check(statSync(path).size<=max,'Oversized input')
  return readFileSync(path,'utf8')
}
function changes(before,after){
  return after.layers.flatMap((layer,i)=>{
    const prior=before.layers[i]
    const fields=Object.keys(layer).filter(k=>JSON.stringify(prior[k])!==JSON.stringify(layer[k]))
    return fields.length?[{id:layer.id,fields}]:[]
  })
}

export async function recover(data,decisions=[]){
  const {source,base,local,incoming,choices}=data
  check(data.version===1&&Array.isArray(choices),'Unknown review format')
  const {scene,drivers}=source
  check(Array.isArray(drivers)&&drivers.length===scene.clocks.length&&
    drivers.every((d,i)=>d.id===scene.clocks[i].id),'Invalid source drivers')
  const history=createHistory(scene)
  await history.recover(local)
  check(!history.unresolved.length,'Finish the existing local review before starting another')
  const ancestor=createHistory(scene)
  await ancestor.recover(base)
  const rows=await history.compare(incoming,base)
  if(rows.length)rows[0].remember()
  const all=[...choices,...decisions]
  check(all.length<=scene.layers.length,'Too many decisions')
  for(const choice of all){
    check(Array.isArray(choice)&&choice.length===2&&choice.every(x=>typeof x==='string'),'Invalid decision')
    const [id,mode]=choice
    const row=history.resume().find(r=>r.id===id)
    check(row,'Layer is absent or already decided: '+id)
    row.apply(mode)
  }
  const pending=history.resume().map(({id,conflicts,own,added})=>({id,conflicts,own,added}))
  const payload={version:1,source,base,local,incoming,choices:all}
  const archive=JSON.stringify({payload,sha256:digest(payload)})
  check(Buffer.byteLength(archive)<=16*limit,'Archive exceeds 16 MiB')
  const current={scene:history.scene,drivers}, earlier={scene:ancestor.scene,drivers}
  for(const entry of [current,earlier])check(Buffer.byteLength(JSON.stringify(entry))<=limit,'Edition exceeds 1 MiB')
  return {archive,current,earlier,checkpoint:await history.checkpoint(),
    report:{ancestor:digest(base),choices:all,pending,inherited:changes(ancestor.scene,history.scene)}}
}

export function openArchive(text){
  const {payload,sha256}=JSON.parse(text)
  check(digest(payload)===sha256,'Damaged review archive')
  return payload
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [out,mode,...args]=process.argv.slice(2)
  check(out&&(mode==='start'&&args.length===4||mode==='resume'&&args.length%2===1),
    'recover.mjs NEW_DIR start SOURCE.json BASE.edits LOCAL.edits OTHER.edits | NEW_DIR resume ARCHIVE.json [LAYER keep|combine|replace ...]')
  let data
  const decisions=[]
  if(mode==='start'){
    const [source,base,local,incoming]=args.map(path=>read(path))
    let envelope=JSON.parse(source)
    if(envelope.v!==undefined||envelope.sha256!==undefined){
      const scene=await unpack(Buffer.from(source))
      envelope={scene,drivers:driversFor(scene)}
    }
    data={version:1,source:envelope,base,local,incoming,choices:[]}
  }else{
    data=openArchive(read(args.shift(),16*limit))
    for(let i=0;i<args.length;i+=2)decisions.push(args.slice(i,i+2))
  }
  const {archive,current,earlier,checkpoint,report}=await recover(data,decisions)
  mkdirSync(out,{mode:0o700})
  try{
    const save=(name,text)=>writeFileSync(join(out,name),text,{flag:'wx'})
    save('archive.json',archive)
    save('current.edits',checkpoint)
    save('original.json',await pack(data.source.scene))
    save('current.json',JSON.stringify(current))
    save('ancestor.json',JSON.stringify(earlier))
    save('review.json',JSON.stringify(report,null,2))
    execFileSync(process.execPath,[fileURLToPath(new URL('./editions.mjs',import.meta.url)),
      ...['compare.html','ancestor.json','current.json'].map(name=>join(out,name))],{stdio:'inherit'})
    console.log(JSON.stringify(report,null,2))
  }catch(error){rmSync(out,{recursive:true,force:true});throw error}
}
