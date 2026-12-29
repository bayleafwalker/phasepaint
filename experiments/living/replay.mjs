// Bind an editable source to the compiled plate by rebuilding it before replay.
// The native player consumes ordered pairs only and does all compositing.
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {openSync,closeSync,readFileSync,writeFileSync,mkdtempSync,rmSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import {identity,readTake,MAX_TAKE_BYTES,owners,frameAt} from './direction.mjs'
import {phaseRecords} from './performance.mjs'
import {prepare,renderValidated} from './render.mjs'
import {activeEvents} from './drivers.mjs'
import {compareTake} from './lifeblood/reveal.mjs'
import {openProgram} from './lifeblood/program.mjs'
import {stream} from './native-stream.mjs'
import {unpack} from './bundle.mjs'

const MiB=1024**2
function read(path,limit){
  const stat=lstatSync(path)
  if(!stat.isFile()||stat.size<1||stat.size>limit)throw Error('Missing or oversized file '+path)
  return readFileSync(path)
}
const inflate=b=>gunzipSync(b,{maxOutputLength:32*MiB})
export async function replay(src,pack,record,point){
  const source=read(src,MiB),obj=JSON.parse(source)
  const scene=prepare(obj.v===1?await unpack(source):obj.scene??obj)
  const hash=await identity(scene)
  const take=readTake(read(record,MAX_TAKE_BYTES).toString(),scene,hash)
  const n=take.frames.length,bytes=scene.width*scene.height*4
  if(n*bytes>2e9)throw Error('Take exceeds 2 GB of render work')
  const gzip=read(pack,32*MiB),raw=inflate(gzip)
  const program=await openProgram(readFileSync(new URL('lifeblood/life.wasm',import.meta.url)),raw)
  const dir=mkdtempSync(join(tmpdir(),'phasepaint-replay-'))
  try{
    writeFileSync(join(dir,'demo.qfp.gz'),gzip)
    const input=join(dir,'input.json')
    writeFileSync(input,source)
    const fd=openSync(input,'r')
    try{
      const r=spawnSync(process.env.PLAYER,['--compile',String(program.hz)],{
        stdio:[fd,'pipe','pipe'],timeout:60000,maxBuffer:33*MiB})
      if(r.error)throw r.error
      if(r.status!==0||!inflate(r.stdout).equals(raw))throw Error('Program differs from compiled source')
    }finally{closeSync(fd)}
    const records=phaseRecords(take),digest=createHash('sha256')
    const phases=i=>frameAt(take,take.frames[i][0])
    let trace
    if(point){
      const [ms,x,y]=point
      if(point.length!==3||!Number.isSafeInteger(ms)||ms<0||ms>take.frames.at(-1)[0])throw Error('Invalid trace time')
      const at=frameAt(take,ms)
      const coverage=compareTake(program,x,y,take)
      const names=scene.layers.map(l=>l.id)
      const named=row=>({...row,visible:names[row.visible]??null,under:names[row.under]??null})
      trace={ms,x,y,owners:owners(scene,at,x,y),events:activeEvents(scene,at),
        comparison:coverage.comparison,pairs:coverage.pairs.map(named),runs:coverage.runs.map(named)}
    }
    await stream(dir,n,bytes,(rgba,i)=>{
      const p=phases(i),vector=take.clocks.map(id=>p[id])
      if(!rgba.equals(Buffer.from(program.drawPhases(vector)))||
         !rgba.equals(Buffer.from(renderValidated(scene,p))))throw Error('Pixel mismatch at record '+i)
      digest.update(rgba)
    },'--phase-stream',records)
    await stream(dir,n,8,(bits,i)=>{
      const p=phases(i),events=activeEvents(scene,p)
      const expected=scene.events.reduce((mask,e,j)=>events.includes(e.id)?mask|(1n<<BigInt(j)):mask,0n)
      if(bits.readBigUInt64LE()!==expected||events.join()!==program.eventsAtPhases(take.clocks.map(id=>p[id])).join())
        throw Error('Event mismatch at record '+i)
    },'--membership-stream',records)
    return {scene:scene.id,hash,frames:n,durationMs:take.frames.at(-1)[0],rgbaSha256:digest.digest('hex'),trace}
  }finally{rmSync(dir,{recursive:true,force:true})}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  if(!process.env.PLAYER||![5,8].includes(process.argv.length))
    throw Error('PLAYER=... node replay.mjs SOURCE PACK TAKE [MS X Y]')
  console.log(JSON.stringify(await replay(...process.argv.slice(2,5),
    process.argv.length===8?process.argv.slice(5).map(Number):undefined),null,2))
}
