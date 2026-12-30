// Run each policy in a fresh process with node --expose-gc. Weak references
// catch stale Wasm arenas even if the SDK's own counters look correct.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {crc32} from 'node:zlib'
import {openEdition} from './request.mjs'

const [policy,profile='indexed']=process.argv.slice(2)
assert.ok(global.gc&&['keep','trim','close','suspend'].includes(policy)&&['indexed','layers'].includes(profile),'Use node --expose-gc sdk/bench-indexed-trim.mjs keep|trim|close|suspend [indexed|layers]')
const memories=[],seen=new WeakSet(),held=[]
const proto=WebAssembly.Memory.prototype
const buffer=Object.getOwnPropertyDescriptor(proto,'buffer')
Object.defineProperty(proto,'buffer',{...buffer,get(){
  if(!seen.has(this)){
    seen.add(this)
    memories.push(new WeakRef(this))
    if(process.env.INJECT_RETAIN)held.push(this)
  }
  return buffer.get.call(this)
}})
async function measure(stage,expected){
  for(let i=0;i<3;i++){
    await new Promise(resolve=>setImmediate(resolve))
    global.gc()
  }
  const {rss,arrayBuffers}=process.memoryUsage()
  const linear=memories.reduce((n,ref)=>n+(ref.deref()?.buffer.byteLength??0),0)
  console.log(stage,linear,rss,arrayBuffers)
  assert.equal(linear,expected)
}

const layers=profile==='layers'
const indexed=readFileSync('web/runtime.wasm')
const life=readFileSync('experiments/living/lifeblood/life.wasm')
const scene=await openEdition(readFileSync(layers?'experiments/living/lifeblood/programs/north-mole.qfp.gz':
  'experiments/longform/demo.qfp.gz'),{indexed,life,limits:{maxPixels:3440*1440},patches:'auto',indexedScratch:'adaptive'})
let r=await scene.createRenderer()
const q={outputWidth:358,outputHeight:150,sample:617n}
if(layers)q.phases={[scene.info.clocks[0]]:[2,5]}
const record=scene.save(q)
const checksum=crc32(r.updateView(q).rgba)
const deadline=r.nextChange(q),events=r.events(q)
const low=r.memory.linearBytes
await measure('small',low)
const times=[]
for(let cycle=0;cycle<3;cycle++){
  r.updateView({outputWidth:3440,outputHeight:1440,sample:382n})
  await measure('wide',r.memory.linearBytes)
  assert.equal(crc32(r.updateView(q).rgba),checksum)
  const high=r.memory.linearBytes
  await measure('returned',high)
  const reclaimable=r.reclaimableBytes
  const start=performance.now()
  if(policy==='trim')assert.equal(r.trimScratch(),reclaimable)
  if(policy==='suspend')assert.equal(r.suspend(),high)
  if(policy==='close'){r.close();r=null}
  const trimMs=performance.now()-start
  await measure('idle',policy==='close'||policy==='suspend'?0:policy==='trim'?high-reclaimable:high)
  const request=scene.restore(record)
  const begin=performance.now()
  if(!r)r=await scene.createRenderer()
  else if(r.suspended)await r.resume()
  const result=r.updateView(request)
  const resumeMs=performance.now()-begin
  assert.equal(result.uploadPixels,policy==='keep'?0:358*150)
  assert.equal(crc32(result.rgba),checksum)
  assert.equal(r.nextChange(request),deadline)
  assert.deepEqual(r.events(request),events)
  assert.deepEqual(scene.save(request),record)
  await measure('resumed',policy==='keep'?high:low)
  times.push({trimMs,resumeMs})
}
r.close()
scene.close()
await measure('closed',0)
console.log(profile,policy,times)
