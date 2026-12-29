import test from 'node:test'
import assert from 'node:assert/strict'
import {crc,edition,manifest} from './edition.mjs'

const plates=Array.from({length:9},(_,i)=>new Uint8Array(32).fill(i))
const valid=manifest(plates,plates,null,null)

test('PT01 charges the complete edition before opening a single plate',()=>{
  assert.equal(edition(valid,288).decoded,288)
  for(const cap of [287,-1,NaN,Infinity])assert.throws(()=>edition(valid,cap),/budget/)
  assert.throws(()=>manifest(plates.slice(1),plates),/Incomplete/)
  assert.throws(()=>manifest(plates,plates,new Uint8Array(8),valid),/Incomplete/)
  assert.throws(()=>edition(valid.slice(1)),/size/)
  const broken=valid.slice()
  broken[33]^=1
  assert.throws(()=>edition(broken),/header/)
})

test('even correctly checksummed declarations must satisfy the profile',()=>{
  function change(index,value){
    const out=valid.slice(),view=new DataView(out.buffer)
    for(const i of index)view.setUint32(i*4,value,true)
    view.setUint32(124,crc(out.subarray(0,124)),true)
    return out
  }
  for(const i of [0,1,2,3])assert.throws(()=>edition(change([i],2)),/header/)
  for(const n of [0,31,33,33554436])assert.throws(()=>edition(change([28],n)),/plate size/)
  assert.throws(()=>edition(change([4,7,10,13,16,19],33554432)),/budget/)
  assert.throws(()=>edition(change([1],1),3840*2160*4+287),/budget/)
})

import {memoryPlan,memoryPool,openTiles} from './edition.mjs'
import {readFileSync} from 'node:fs'

test('working sets separate framebuffers, program storage, decoder and open scratch',async()=>{
  for(const n of [0,-1,NaN,Infinity,1.5])assert.throws(()=>memoryPool(n),/budget/)
  assert.throws(()=>memoryPlan(valid,'shader'),/backend/)
  const native=memoryPlan(valid,'native'),web=memoryPlan(valid)
  assert.equal(native.programs,288)
  assert.equal(native.frames,2*3840*2160*4)
  assert.equal(native.temporary,32)
  assert.equal(native.peak,288+native.frames+9*4096+32)
  const {instance}=await WebAssembly.instantiate(readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url)))
  assert.equal(instance.exports.memory.buffer.byteLength,17*65536)
  const pages=17+1+Math.ceil(1280*720*4/65536)
  assert.equal(web.decoder,9*(pages*65536+32+64+1048576))
  const wire=valid.slice(),view=new DataView(wire.buffer)
  view.setUint32(4,1,true)
  view.setUint32(124,crc(wire.subarray(0,124)),true)
  const ground=memoryPlan(wire)
  assert.equal(ground.ground,3840*2160*4)
  assert(ground.decoder>web.decoder)
  assert.equal(memoryPlan(wire,'native').resident-native.resident,ground.ground)
  assert.throws(()=>memoryPool(web.peak-1).reserve(valid),/budget/)
})

function fixture(pool){
  const events=[]
  const canvas={width:3840,height:2160,hasAttribute:()=>false,getContext:()=>({})}
  const get=async name=>{
    events.push(name)
    return name==='life.wasm'?new Uint8Array():plates[Number(name[0])]
  }
  const open=async()=>({
    info:{profile:'layers',width:1280,height:720,hz:60,cost:{programBytes:32}},
    createRenderer:async()=>({close:()=>events.push('renderer closed')}),
    close:()=>events.push('scene closed')
  })
  return {canvas,pool,get,open,events}
}
test('simultaneous opens reserve before I/O, then lend scratch to the next view',async()=>{
  const cost=memoryPlan(valid)
  const budget=cost.resident+cost.peak
  const pool=memoryPool(budget)
  const a=fixture(pool),b=fixture(pool)
  const first=openTiles(valid,a)
  assert.equal(pool.stats.opening,1)
  await assert.rejects(openTiles(valid,b),/shared budget/)
  assert.deepEqual(b.events,[])
  const left=await first
  assert.equal(pool.stats.used,cost.resident)
  const right=await openTiles(valid,b)
  assert.equal(pool.stats.peak,budget)
  assert.equal(pool.stats.active,2)
  assert.equal(pool.stats.opening,0)
  assert.equal(pool.stats.used,2*cost.resident)
  left.close()
  left.close()
  assert.equal(pool.stats.used,cost.resident)
  assert.equal(left.tiles.length,0)
  right.close()
  assert.equal(pool.stats.used,0)
  assert.equal(a.events.filter(e=>e==='renderer closed').length,9)
})

test('broken plate and cancellation release every charge and completed renderer',async()=>{
  const pool=memoryPool(memoryPlan(valid).peak)
  const bad=fixture(pool)
  await assert.rejects(openTiles(valid,{...bad,get:(name,...args)=>bad.get(name==='7.pp'?'6.pp':name,...args)}),/plate 7/)
  assert.equal(bad.events.filter(e=>e==='renderer closed').length,7)
  assert.equal(pool.stats.used,0)
  const stop=new AbortController()
  const pending=openTiles(valid,{...fixture(pool),signal:stop.signal})
  stop.abort()
  await assert.rejects(pending,{name:'AbortError'})
  assert.equal(pool.stats.used,0)
  assert.equal(pool.stats.opening,0)
  const entry=pool.reserve(valid)
  entry.close()
  assert.throws(()=>entry.ready(),/closed/)
})

test('retained plans reserve all Wasm mask pages plus nine host masks',()=>{
  const cost=memoryPlan(valid,'retained'),web=memoryPlan(valid)
  const cells=160*90*4
  const growth=9*65536*(Math.ceil((1280*720*4+cells)/65536)-Math.ceil(1280*720*4/65536))
  assert.equal(cost.linear-web.linear,growth)
  assert.equal(cost.resident-web.resident,growth+9*cells)
  assert.throws(()=>memoryPool(cost.peak-1).reserve(valid,'retained'),/budget/)
})

test('packed tile buffers are charged before asset I/O',()=>{
  const cost=memoryPlan(valid,'batch'),retained=memoryPlan(valid,'retained')
  const baseline=1280*720*4+160*90*4
  const extra=9*65536*(Math.ceil((baseline+221*4160)/65536)-Math.ceil(baseline/65536))
  assert.equal(cost.linear-retained.linear,extra)
  assert.equal(cost.peak-retained.peak,extra)
  assert.throws(()=>memoryPool(cost.peak-1).reserve(valid,'batch'),/budget/)
})
