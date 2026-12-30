// Run with node --expose-gc. Count Wasm allocations directly, separately
// from process RSS and JavaScript buffers retained after collection.
import {readFileSync} from 'node:fs'
import {crc32} from 'node:zlib'
import assert from 'node:assert/strict'
import {open} from './core.mjs'
import {pattern} from './layer-fixture.mjs'

const input=pattern(2),life=readFileSync('experiments/living/lifeblood/life.wasm')
const memory=[]
const instantiate=WebAssembly.instantiate
WebAssembly.instantiate=async(...args)=>{
  const result=await instantiate(...args)
  memory.push(new WeakRef(result.instance.exports.memory))
  return result
}
async function measure(){
  for(let i=0;i<3;i++){
    await new Promise(resolve=>setImmediate(resolve))
    global.gc()
  }
  const {rss,arrayBuffers}=process.memoryUsage()
  const linear=memory.reduce((n,ref)=>n+(ref.deref()?.buffer.byteLength??0),0)
  return {linear,arrayBuffers,rss}
}
const before=await measure()
const scene=await open(input,{life})
const views=[],checks=[]
const t=performance.now()
let gcMs=0
for(let i=0;i<16;i++){
  const r=await scene.createRenderer()
  const q={sample:i*57,outputWidth:137,outputHeight:55}
  const out=new Uint8Array(137*55*4)
  r.draw(q,out)
  checks.push(crc32(out))
  views.push({r,q,out})
  if(i===0||i===15){
    const stamp=performance.now()
    const {linear,arrayBuffers,rss}=await measure()
    const elapsed=stamp-t-gcMs
    gcMs+=performance.now()-stamp
    assert.equal(memory.length,1)
    assert.equal(scene.info.memory.linearBytes,linear)
    console.log({views:i+1,instances:memory.length,linear,jsBytes:arrayBuffers-before.arrayBuffers,
      rssDelta:rss-before.rss,viewAndDrawMs:Math.round(elapsed*10)/10})
  }
}
assert.equal(new Set(checks).size,16)
scene.close()
for(let i=15;i>=0;i--){
  const {r,q,out}=views[i]
  out.fill(0)
  assert.equal(crc32(r.draw(q,out)),checks[i])
  r.close()
}
const checksum=crc32(new Uint8Array(new Uint32Array(checks).buffer))
assert.equal(checksum,4248717712)
console.log({checksum})
const after=await measure()
console.log({closedLinear:after.linear})
assert.equal(after.linear,0)
