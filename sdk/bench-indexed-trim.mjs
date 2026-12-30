// Run each policy in a fresh process with node --expose-gc. Weak references
// catch stale Wasm arenas even if the SDK's own counters look correct.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {crc32} from 'node:zlib'
import {openEdition} from './request.mjs'

const policy=process.argv[2]
assert.ok(global.gc&&['keep','trim'].includes(policy),'Use node --expose-gc sdk/bench-indexed-trim.mjs keep|trim')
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

const indexed=readFileSync('web/runtime.wasm')
const scene=await openEdition(readFileSync('experiments/longform/demo.qfp.gz'),{
  indexed,limits:{maxPixels:3440*1440},patches:'auto',indexedScratch:'adaptive'})
const memory=scene.info.memory,r=await scene.createRenderer()
const q={outputWidth:358,outputHeight:150,sample:617n}
const record=scene.save(q)
const checksum=crc32(r.updateView(q).rgba)
const deadline=r.nextChange(q)
const low=memory.linearBytes
await measure('small',low)
const times=[]
for(let cycle=0;cycle<3;cycle++){
  r.updateView({outputWidth:3440,outputHeight:1440,sample:382n})
  await measure('wide',memory.linearBytes)
  assert.equal(crc32(r.updateView(q).rgba),checksum)
  const high=memory.linearBytes
  await measure('returned',high)
  const reclaimable=r.reclaimableBytes
  const start=performance.now()
  if(policy==='trim')assert.equal(r.trimIndexed(),reclaimable)
  const trimMs=performance.now()-start
  await measure('idle',policy==='trim'?high-reclaimable:high)
  const request=scene.restore(record)
  const begin=performance.now()
  const result=r.updateView(request)
  const resumeMs=performance.now()-begin
  assert.equal(result.uploadPixels,policy==='trim'?358*150:0)
  assert.equal(crc32(result.rgba),checksum)
  assert.equal(r.nextChange(request),deadline)
  assert.deepEqual(scene.save(request),record)
  await measure('resumed',policy==='trim'?low:high)
  times.push({trimMs,resumeMs})
}
r.close()
scene.close()
await measure('closed',0)
console.log(policy,times)
