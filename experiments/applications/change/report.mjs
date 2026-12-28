import {controls} from './controls.mjs'
import {spawn,execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gunzipSync} from 'node:zlib'
import {beacon} from '../../living/beacon.mjs'
import {openProgram} from '../../living/lifeblood/program.mjs'
import {sample,driversFor,poseCount,activeEvents} from '../../living/drivers.mjs'
import {enumerateBoundaryFrames,sampleLoop} from '../../living/phase-proof.mjs'
import {phaseIndex} from '../../living/phases.mjs'
import {meter,ffmpeg} from './measure.mjs'

const hz=144
const hash=b=>createHash('sha256').update(b).digest('hex')
const file=path=>readFileSync(new URL(path,import.meta.url))
const reed=JSON.parse(file('../../living/scene.json'))

// Reuse the finite phase partition. Cache the reference pixels per pose
// tuple so the long run needs no full-frame history.
function oracle(scene,drivers){
  const tracks=scene.layers.filter(l=>l.clock).map(l=>[l.clock,poseCount(l)])
  const key=p=>tracks.map(([clock,n])=>phaseIndex(p[clock],n)).join(',')
  const {frames,combinations}=enumerateBoundaryFrames(scene)
  const index=new Map()
  for(const f of frames)index.set(key(f.phases),Buffer.from(f.pixels))
  const at=t=>index.get(key(sample(scene,t,drivers,hz)))
  return {at,combinations}
}

async function stream(dir,count,bytes,accept){
  const p=spawn(process.env.PLAYER,['--crop-stream','demo',String(count)],{
    stdio:['ignore','pipe','inherit'],env:{...process.env,PP_PACK_DIR:dir},timeout:120000})
  const end=new Promise(resolve=>{
    p.once('error',resolve)
    p.once('close',(code,signal)=>resolve(code===0?null:Error('Player exit '+(signal||code))))
  })
  let offset=0,tick=0
  const frame=Buffer.alloc(bytes)
  try{
    for await(const chunk of p.stdout){
      let pos=0
      while(pos<chunk.length){
        const n=Math.min(chunk.length-pos,bytes-offset)
        chunk.copy(frame,offset,pos,pos+n)
        pos+=n
        offset+=n
        if(offset===bytes){accept(frame,tick++);offset=0}
      }
    }
    const error=await end
    if(error)throw error
    if(offset||tick!==count)throw Error('Incomplete native loop')
  }finally{if(p.exitCode===null)p.kill()}
}

export async function inspect(scene){
  const {id,width,height}=scene,drivers=driversFor(scene)
  const pack=file('../../living/lifeblood/programs/'+id+'.qfp.gz')
  const decoded=gunzipSync(pack,{maxOutputLength:32*1024*1024})
  if(decoded.toString('ascii',0,4)!=='LFB1'||decoded.readUInt32LE(4)!==width||
    decoded.readUInt32LE(8)!==height||decoded.readUInt32LE(12)!==hz)throw Error('Wrong LFB1 profile')
  const wasm=file('../../living/lifeblood/life.wasm')
  const program=await openProgram(wasm,decoded)
  if(program.width!==width||program.height!==height||program.hz!==hz)throw Error('Wrong Wasm profile')
  const loop=Number(sampleLoop(scene,drivers,hz))
  const bytes=4*width*height
  if(loop>1000000||loop*bytes>2e9)throw Error('Stream exceeds pilot budget')
  const {at,combinations}=oracle(scene,drivers)
  const {push,maxima}=meter(width*height,hz)
  let previous=at(-2*hz-1)
  for(let t=-2*hz;t<0;t++){
    const current=at(t)
    push(previous,current,t)
    previous=current
  }
  const ffCount=Math.min(loop,20*hz)
  const excerpt=Buffer.alloc(ffCount*bytes)
  const dir=mkdtempSync(join(tmpdir(),'phasepaint-change-'))
  try{
    writeFileSync(join(dir,'demo.qfp.gz'),pack)
    await stream(dir,loop,bytes,(frame,tick)=>{
      const reference=at(tick)
      if(!frame.equals(reference))throw Error(id+' native mismatch at '+tick)
      const pixels=program.draw(tick)
      if(!frame.equals(Buffer.from(pixels.buffer,pixels.byteOffset,pixels.byteLength)))
        throw Error(id+' Wasm mismatch at '+tick)
      const events=activeEvents(scene,sample(scene,tick,drivers,hz))
      if(events.join()!==program.events(tick).join())throw Error(id+' Wasm event mismatch at '+tick)
      push(previous,reference,tick)
      previous=reference
      if(tick<ffCount)frame.copy(excerpt,tick*bytes)
    })
  }finally{rmSync(dir,{recursive:true,force:true})}
  return {id,width,height,hz,packSha256:hash(pack),wasmSha256:hash(wasm),combinations,matchedNativeFrames:loop,matchedWasmFramesAndEvents:loop,maxima,
    ffmpegPrefix:ffmpeg(excerpt,width,height,hz)}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(!process.env.PLAYER)throw Error('Set PLAYER to the native Blood player')
  const ffmpegVersion=execFileSync(process.env.FFMPEG||'ffmpeg',['-version'],{encoding:'utf8'}).split('\n')[0]
  const paintings=[]
  for(const scene of [reed,beacon()])paintings.push(await inspect(scene))
  console.log(JSON.stringify({ffmpegVersion,paintings,controls:controls()},null,2))
}
