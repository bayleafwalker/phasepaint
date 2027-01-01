import {controls} from './controls.mjs'
import {stream} from '../../living/native-stream.mjs'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gunzipSync} from 'node:zlib'
import {locationFor} from '../../living/library.mjs'
import {readCollection} from '../../living/collection.mjs'
import {openProgram} from '../../living/lifeblood/program.mjs'
import {sample,driversFor,poseCount,activeEvents} from '../../living/drivers.mjs'
import {boundaryInputs,sampleLoop} from '../../living/phase-proof.mjs'
import {prepare,renderValidated} from '../../living/render.mjs'
import {phaseIndex} from '../../living/phases.mjs'
import {meter,ffmpeg} from './measure.mjs'

const hz=144
const hash=b=>createHash('sha256').update(b).digest('hex')
const file=path=>readFileSync(new URL(path,import.meta.url))


// Reuse the finite phase partition. Cache the reference pixels per pose
// tuple so the long run needs no full-frame history.
function oracle(scene,drivers){
  const tracks=scene.layers.filter(l=>l.clock).map(l=>[l.clock,poseCount(l)])
  const key=p=>tracks.map(([clock,n])=>phaseIndex(p[clock],n)).join(',')
  const index=new Map()
  prepare(scene)
  // Adjacent layers driven by one clock can be composited independently
  // before the crossing. Bound this auxiliary cache to 16 MiB. All source
  // layers have binary masks and opaque ink. Transparent pixels are zero.
  const groups=[]
  for(const layer of scene.layers){
    if(!groups.length||groups.at(-1).clock!==layer.clock)
      groups.push({clock:layer.clock,layers:[],frames:new Map()})
    groups.at(-1).layers.push(layer)
  }
  let remaining=16*1024*1024
  function reference(phases){
    const rgba=new Uint32Array(scene.width*scene.height)
    for(const {clock,layers,frames} of groups){
      const k=clock?layers.map(l=>phaseIndex(phases[clock],poseCount(l))).join(','):''
      if(!frames.has(k)){
        if(remaining<rgba.byteLength)return Buffer.from(renderValidated(scene,phases))
        remaining-=rgba.byteLength
        frames.set(k,new Uint32Array(renderValidated({...scene,layers},phases).buffer))
      }
      const fg=frames.get(k)
      for(let j=0;j<rgba.length;j++)if(fg[j])rgba[j]=fg[j]
    }
    return Buffer.from(rgba.buffer)
  }
  // Retain only poses reached in this sampling profile.
  function at(t){
    const phases=sample(scene,t,drivers,hz),k=key(phases)
    if(!index.has(k)){
      if(index.size>=4096||(index.size+1)*scene.width*scene.height>64_000_000)
        throw RangeError('Reference cache exceeds frame or pixel budget')
      index.set(k,reference(phases))
    }
    return index.get(k)
  }
  async function verifyInputs(program,dir){
    const limit=Math.min(65536,Math.floor(100_000_000/(scene.width*scene.height)))
    let combinations=0
    for(const phases of boundaryInputs(scene,limit)){
      const vector=scene.clocks.map(c=>phases[c.id])
      const expected=reference(phases)
      if(combinations%211===0&&!expected.equals(Buffer.from(renderValidated(scene,phases))))throw Error('Source composition mismatch')
      if(!expected.equals(Buffer.from(program.drawPhases(vector)))||
         activeEvents(scene,phases).join()!==program.eventsAtPhases(vector).join())
        throw Error(scene.id+' independent phase mismatch at cell '+combinations)
      combinations++
    }
    const input=Buffer.alloc(combinations*scene.clocks.length*8)
    let offset=0
    for(const phases of boundaryInputs(scene,limit))
      offset=encode(input,offset,scene,phases)
    const cells=boundaryInputs(scene,limit)
    await stream(dir,combinations,4*scene.width*scene.height,(frame,i)=>{
      if(!frame.equals(reference(cells.next().value)))
        throw Error(scene.id+' native phase mismatch at cell '+i)
    },'--phase-stream',input)
    const events=boundaryInputs(scene,limit)
    await stream(dir,combinations,8,(bits,i)=>{
      checkEvents(scene,bits,events.next().value,i)
    },'--membership-stream',input)
    return combinations
  }
  return {at,index,verifyInputs}
}

function encode(input,offset,scene,phases){
  for(const {id} of scene.clocks)
    for(const n of phases[id])offset=input.writeUInt32LE(Number(n),offset)
  return offset
}
function checkEvents(scene,bits,phases,i){
  const events=new Set(activeEvents(scene,phases))
  let expected=0n
  scene.events.forEach(({id},j)=>{if(events.has(id))expected|=1n<<BigInt(j)})
  if(bits.readBigUInt64LE()!==expected)throw Error(scene.id+' native event mismatch at '+i)
}

export async function inspect(scene){
  const {id,width,height}=scene,drivers=driversFor(scene)
  const pack=file('../../living/'+locationFor(id))
  const decoded=gunzipSync(pack,{maxOutputLength:32*1024*1024})
  if(decoded.toString('ascii',0,4)!=='LFB1'||decoded.readUInt32LE(4)!==width||
    decoded.readUInt32LE(8)!==height||decoded.readUInt32LE(12)!==hz)throw Error('Wrong LFB1 profile')
  const wasm=file('../../living/lifeblood/life.wasm')
  const program=await openProgram(wasm,decoded)
  if(program.width!==width||program.height!==height||program.hz!==hz)throw Error('Wrong Wasm profile')
  const loop=Number(sampleLoop(scene,drivers,hz))
  const bytes=4*width*height
  if(loop>1000000||loop*bytes>2e9)throw Error('Stream exceeds pilot budget')
  const {at,index,verifyInputs}=oracle(scene,drivers)
  const {push,maxima}=meter(width*height,hz)
  let previous=at(-2*hz-1)
  for(let t=-2*hz;t<0;t++){
    const current=at(t)
    push(previous,current,t)
    previous=current
  }
  const ffCount=Math.min(loop,20*hz)
  const excerpt=Buffer.alloc(ffCount*bytes)
  if(loop*scene.clocks.length*8>32*1024*1024)throw Error('Sample input exceeds 32 MiB')
  const input=Buffer.alloc(loop*scene.clocks.length*8)
  let combinations
  const dir=mkdtempSync(join(tmpdir(),'phasepaint-change-'))
  try{
    writeFileSync(join(dir,'demo.qfp.gz'),pack)
    await stream(dir,loop,bytes,(frame,tick)=>{
      const reference=at(tick)
      if(!frame.equals(reference))throw Error(id+' native mismatch at '+tick)
      const pixels=program.draw(tick)
      if(!frame.equals(Buffer.from(pixels.buffer,pixels.byteOffset,pixels.byteLength)))
        throw Error(id+' Wasm mismatch at '+tick)
      const phases=sample(scene,tick,drivers,hz)
      encode(input,tick*scene.clocks.length*8,scene,phases)
      const events=activeEvents(scene,phases)
      const vector=scene.clocks.map(c=>phases[c.id])
      const supplied=program.drawPhases(vector)
      if(!frame.equals(Buffer.from(supplied.buffer,supplied.byteOffset,supplied.byteLength)))
        throw Error(id+' supplied phase mismatch at '+tick)
      if(events.join()!==program.eventsAtPhases(vector).join())throw Error(id+' supplied event mismatch at '+tick)
      if(events.join()!==program.events(tick).join())throw Error(id+' Wasm event mismatch at '+tick)
      push(previous,reference,tick)
      previous=reference
      if(tick<ffCount)frame.copy(excerpt,tick*bytes)
    })
    combinations=await verifyInputs(program,dir)
    await stream(dir,loop,8,(bits,t)=>checkEvents(scene,bits,sample(scene,t,drivers,hz),t),'--membership-stream',input)
  }finally{rmSync(dir,{recursive:true,force:true})}
  return {id,width,height,hz,packSha256:hash(pack),wasmSha256:hash(wasm),combinations,sampledPoses:index.size,matchedNativeFrames:loop,matchedNativeEvents:loop,matchedNativeCells:combinations,matchedWasmFramesAndEvents:loop,matchedPhaseVectors:loop,maxima,
    ffmpegPrefix:ffmpeg(excerpt,width,height,hz)}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(!process.env.PLAYER)throw Error('Set PLAYER to the native Phasepaint Player')
  const ffmpegVersion=execFileSync(process.env.FFMPEG||'ffmpeg',['-version'],{encoding:'utf8'}).split('\n')[0]
  const paintings=[]
  for(const scene of await readCollection(file('../../living/paintings.living')))paintings.push(await inspect(scene))
  console.log(JSON.stringify({ffmpegVersion,paintings,controls:controls()},null,2))
}
