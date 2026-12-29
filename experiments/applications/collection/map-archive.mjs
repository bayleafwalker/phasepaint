// A project is an explicit set of source files. Never copy a directory tree
// or restore executable viewer bytes supplied by an archive.
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {existsSync,lstatSync,mkdirSync,readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {readShot} from '../../../studio/spatial/shots.mjs'

const MiB=1024**2
const hash=b=>createHash('sha256').update(b).digest('hex')
const script=path=>fileURLToPath(new URL(path,import.meta.url))
const fail=message=>{throw Error(message)}
function read(path,limit){
  const stat=lstatSync(path)
  if(!stat.isFile()||stat.size<1||stat.size>limit)fail('Invalid project file '+path)
  return readFileSync(path)
}
function python(...args){
  const child=spawnSync(process.env.PY||'python3',args,{stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:240000})
  if(child.error)throw child.error
  if(child.status!==0)fail(child.stderr||'Map validation failed')
}

// Derive names from the project schema on both save and recovery. No path
// from the archive is joined until this exact set has been checked.
function inventory(get,has){
  const config=JSON.parse(get('maps.json'))
  if(![1,2].includes(config.version))fail('Unknown map version')
  const masks=['depth','cloud','rain','snow','settle','motion','phase','wind','lock']
  if(config.version===2)masks.push('normal','light','shadow')
  if('mirror' in config)masks.push('pool')
  const inputs=new Set(['maps.json','base.png'])
  if(config.sway!==null){masks.push('cap');inputs.add('front.png')}
  for(const name of masks)inputs.add(name+'.png')
  if(has('spatial.json')){
    inputs.add('spatial.json')
    const {surfaces}=JSON.parse(get('spatial.json'))
    if(!Array.isArray(surfaces)||surfaces.length>16)fail('Invalid surfaces')
    for(const {id} of surfaces){
      if(typeof id!=='string'||!/^[a-z][a-z0-9-]{0,31}$/.test(id))fail('Invalid surface name')
      inputs.add(id+'.png')
    }
    if(has('backing.json'))inputs.add('backing.json')
  }
  const names=new Set(inputs)
  if(has('editor.json')){
    names.add('editor.json');names.add('source.png')
    for(const key of masks)names.add('edits-'+key+'.png')
  }
  return {inputs,names}
}

export async function checkProject(project){
  if(!project||!Array.isArray(project.files)||project.files.length>64)fail('Invalid map project')
  const files=new Map()
  let budget=40*MiB
  for(const {name,data,sha256} of project.files){
    if(typeof name!=='string'||files.has(name)||typeof data!=='string'||data.length>24*MiB)
      fail('Invalid map asset')
    const bytes=Buffer.from(data,'base64')
    budget-=bytes.length
    if(!bytes.length||bytes.length>16*MiB||budget<0||bytes.toString('base64')!==data||hash(bytes)!==sha256)
      fail('Damaged or oversized map asset')
    files.set(name,bytes)
  }
  const {inputs,names}=inventory(name=>files.get(name),name=>files.has(name))
  if(files.size!==names.size||[...names].some(n=>!files.has(n)))fail('Unexpected or missing project file')
  const {camera,shot}=project
  if(camera!==null){
    const c=camera
    if(!inputs.has('spatial.json')||c?.version!==1||!Array.isArray(c.cameras)||
       c.cameras.length<3||c.cameras.length>65||!Number.isInteger(c.frames)||c.frames<1||
       c.frames*c.cameras.length>384||!Number.isInteger(c.stride)||c.stride<1||c.stride>65535||
       !['still','clear','snow','rain','cloud'].includes(c.weather)||
       Object.keys(c.inputs).length!==inputs.size||[...inputs].some(n=>hash(files.get(n))!==c.inputs[n]))
      fail('Camera and map revisions differ')
    if(shot!==null)await readShot(shot,c)
  }else if(shot!==null)fail('Shot requires a live camera')
  return files
}

export async function captureProject(root,cameraDir,shotPath){
  const path=name=>join(root,name)
  if(!lstatSync(root).isDirectory())fail('Expected an extracted map project directory')
  const {names}=inventory(name=>read(path(name),MiB),name=>existsSync(path(name)))
  const files=[]
  let remaining=40*MiB
  for(const name of [...names].sort()){
    const bytes=read(path(name),Math.min(remaining,16*MiB))
    remaining-=bytes.length
    files.push({name,data:bytes.toString('base64'),sha256:hash(bytes)})
  }
  let camera=null
  if(cameraDir){
    if(!lstatSync(cameraDir).isDirectory())fail('Expected a camera directory')
    camera=JSON.parse(read(join(cameraDir,'camera.json'),MiB))
    if(hash(read(join(cameraDir,'demo.qfp.gz'),34*MiB))!==camera.pack||
       hash(read(join(cameraDir,'index.html'),64*MiB))!==camera.viewer)
      fail('Damaged camera export')
  }
  const shot=shotPath?read(shotPath,128*1024).toString('utf8'):null
  const project={files,camera,shot}
  // Validate exactly the archived inputs, isolated from neighbouring files.
  const scratch=mkdtempSync(join(tmpdir(),'phasepaint-archive-check-'))
  try{await restoreProject(project,scratch,false)}
  finally{rmSync(scratch,{recursive:true,force:true})}
  return project
}

export async function restoreProject(project,root,workOnly){
  const files=await checkProject(project)
  const work=join(root,'work'),stage=join(work,'maps')
  mkdirSync(stage,{recursive:true})
  for(const [name,bytes] of files)writeFileSync(join(stage,name),bytes,{flag:'wx'})
  const {camera,shot}=project
  if(camera){
    const tour=join(work,'camera')
    mkdirSync(tour)
    writeFileSync(join(tour,'camera.json'),JSON.stringify(camera,null,2)+'\n',{flag:'wx'})
    if(shot)writeFileSync(join(tour,'shot.json'),shot,{flag:'wx'})
  }
  if(workOnly)return
  python(script('check-maps.py'),stage)
  if(camera){
    const target=join(root,'camera')
    python(script('../../../studio/spatial/camera.py'),'live',stage,target,
      '--frames',camera.frames,'--views',camera.cameras.length,'--weather',camera.weather,'--stride',camera.stride)
    const actual=JSON.parse(read(join(target,'camera.json'),MiB))
    if(JSON.stringify(actual)!==JSON.stringify(camera))fail('Rebuilt camera differs from archived version')
  }
}
