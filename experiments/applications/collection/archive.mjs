// Optional artist backup, kept separate from the public viewer and its packs.
import {createHash} from 'node:crypto'
import {gzipSync,gunzipSync} from 'node:zlib'
import {spawnSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs'
import {identity,readTake} from '../../living/direction.mjs'
import {project} from '../../living/rig/model.mjs'

const MiB=1024**2
const hash=b=>createHash('sha256').update(b).digest('hex')
const tool=fileURLToPath(new URL('deliver.mjs',import.meta.url))
function deliver(...args){
  const child=spawnSync(process.execPath,[tool,...args],{encoding:'utf8',timeout:180000})
  if(child.error)throw child.error
  if(child.status!==0)throw Error(child.stderr)
}
function read(path,limit){
  const stat=lstatSync(path)
  if(!stat.isFile()||stat.size<1||stat.size>limit)throw Error('Invalid size or file '+path)
  return readFileSync(path)
}
async function check(body){
  if(body?.version!==1||!Number.isInteger(body.hz)||body.hz<1||body.hz>1000||
    !Array.isArray(body.sources)||!body.sources.length||body.sources.length>8||
    !Array.isArray(body.edits)||body.edits.length>64)throw Error('Invalid archive')
  const sources=new Map()
  for(const entry of body.sources){
    const s=entry.scene
    if(sources.has(s.id))throw Error('Duplicate scene')
    sources.set(s.id,await identity(s))
  }
  for(const edit of body.edits){
    const scene=body.sources.find(s=>s.scene.id===(edit?.rig===1?edit.scene.id:edit?.scene))?.scene
    if(!scene)throw Error('Unknown source for edit')
    if(edit.rig===1){
      if(await identity(project(edit).scene)!==sources.get(scene.id))throw Error('Wrong rig revision')
    }else readTake(JSON.stringify(edit),scene,sources.get(scene.id))
  }
}

async function save(folder,out,edits){
  if(edits.length>64)throw Error('Too many edits')
  deliver('verify',folder)
  const index=JSON.parse(read(join(folder,'index.json'),4*MiB))
  const sources=index.entries.map(e=>JSON.parse(read(join(folder,'source',e.id+'.json'),MiB)))
  const body={version:1,hz:index.hz,edition:hash(read(join(folder,'index.json'),4*MiB)),sources,edits:[]}
  let remaining=24*MiB
  for(const path of edits){
    const bytes=read(path,Math.min(remaining,8*MiB))
    remaining-=bytes.length
    body.edits.push(JSON.parse(bytes))
  }
  await check(body)
  const bytes=Buffer.from(JSON.stringify(body))
  if(bytes.length>32*MiB)throw Error('Archive exceeds 32 MiB')
  writeFileSync(out,Buffer.concat([Buffer.from('PPA1'+hash(bytes)),gzipSync(bytes)]),{flag:'wx',mode:0o600})
}

async function restore(file,destination,workOnly){
  const dest=resolve(destination)
  if(existsSync(dest))throw Error('Choose a new restore directory')
  const data=read(file,33*MiB)
  const bytes=gunzipSync(data.subarray(68),{maxOutputLength:32*MiB})
  if(data.subarray(0,68).toString()!=='PPA1'+hash(bytes))throw Error('Archive digest mismatch')
  const body=JSON.parse(bytes)
  await check(body)
  const stage=mkdtempSync(dest+'.recover-')
  try{
    const edits=join(stage,'work'),edition=join(stage,'edition')
    mkdirSync(edits)
    const inputs=body.sources.map(({scene,drivers})=>{
      const path=join(edits,scene.id+'.json')
      writeFileSync(path,JSON.stringify({scene,drivers}))
      return path
    })
    body.edits.forEach((edit,i)=>{
      const name=edit.rig===1?edit.scene.id+'.rig':edit.scene+'.take'
      writeFileSync(join(edits,i+'-'+name+'.json'),JSON.stringify(edit))
    })
    if(workOnly){
      renameSync(stage,dest)
      return
    }
    deliver('build',edition,body.hz,...inputs)
    if(hash(read(join(edition,'index.json'),4*MiB))!==body.edition)throw Error('Rebuilt edition differs from archived version')
    deliver('verify',edition)
    renameSync(stage,dest)
  }finally{rmSync(stage,{recursive:true,force:true})}
}

const [mode,src,out,...extra]=process.argv.slice(2)
if(!src||!out||!(mode==='save'||['restore','recover-work'].includes(mode)&&!extra.length))
  throw Error('Use save EDITION FILE [RIG_OR_TAKE...] or restore/recover-work FILE NEW_FOLDER')
if(mode==='save')await save(src,out,extra)
else await restore(src,out,mode==='recover-work')
