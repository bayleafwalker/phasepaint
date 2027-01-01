import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {channels,sharedRuntime} from './playback-pool.mjs'

const small={maxBytes:4096,maxDecodedBytes:8192,maxPixels:512}
const empty={workers:0,views:0,readbackBytes:0,maxBytes:0,maxDecodedBytes:0,maxPixels:0}
function setup(t,settings){
  const workers=[]
  const original=globalThis.Worker
  globalThis.Worker=class{
    ports=[]
    constructor(){workers.push(this)}
    postMessage({value}){this.ports.push(value)}
    terminate(){for(const port of this.ports)port.close()}
  }
  const pool=channels(settings)
  t.after(()=>{
    pool.close()
    if(original===undefined)delete globalThis.Worker
    else globalThis.Worker=original
  })
  return {pool,workers}
}
test('invalid caps cannot create a worker',()=>{
  for(const key of ['workers','maxViews',...Object.keys(small)]){
    for(const n of [0,NaN,-1,0.5,Infinity,Number.MAX_SAFE_INTEGER+1])
      assert.throws(()=>channels({[key]:n}),/budget/)
  }
})
for(const [key,n] of Object.entries(small)){
  test(key+' stays charged until acknowledgement and cannot be returned twice',async t=>{
    const {workers,pool}=setup(t,{workers:1,[key]:2*n})
    const a=pool.reserve(small),b=pool.reserve(small)
    const port=workers[0].ports[0]
    const ack=once(port,'message')
    const done=a.terminate()
    assert.equal(done,a.terminate())
    assert.equal((await ack)[0].op,'close')
    assert.throws(()=>pool.reserve(small),new RegExp(key))
    port.postMessage({released:true})
    await done
    assert.equal(pool.stats()[key],n)
    assert.throws(()=>pool.reserve({...small,[key]:n+1}),new RegExp(key))
    const c=pool.reserve(small)
    assert.equal(pool.stats()[key],2*n)
    await a.terminate()
    assert.equal(pool.stats()[key],2*n)
    pool.close()
    await Promise.all([b.terminate(),c.terminate()])
    assert.deepEqual(pool.stats(),empty)
  })
}
test('a failed worker releases only its own reservations and can be replaced',t=>{
  const {pool,workers}=setup(t,{workers:2})
  const failed=[]
  for(const [id,maxPixels] of [900,100,200,300].entries()){
    const channel=pool.reserve({...small,maxPixels})
    channel.onerror=()=>failed.push(id)
  }
  assert.deepEqual(workers.map(w=>w.ports.length),[1,3])
  workers[1].onerror({preventDefault(){},message:'test failure'})
  assert.deepEqual(failed,[1,2,3])
  assert.deepEqual(pool.stats(),{workers:1,views:1,readbackBytes:0,...small,maxPixels:900})
  pool.reserve(small)
  assert.equal(workers.length,3)
  pool.close()
  assert.deepEqual(failed,[1,2,3])
  assert.deepEqual(pool.stats(),empty)
})

test('only the final consumer cancels a download and stale errors cannot evict its replacement',async()=>{
  const requests=[]
  const runtime=sharedRuntime((url,signal)=>{
    const task=Promise.withResolvers()
    requests.push({...task,signal})
    return task.promise
  })
  const a=new AbortController(),b=new AbortController(),c=new AbortController()
  const url=new URL('https://local.test/life.wasm')
  const first=runtime(url,a.signal),second=runtime(url,b.signal)
  assert.equal(requests.length,1)
  a.abort()
  await assert.rejects(first,{name:'AbortError'})
  assert.equal(requests[0].signal.aborted,false)
  b.abort()
  await assert.rejects(second,{name:'AbortError'})
  assert.equal(requests[0].signal.aborted,true)
  const third=runtime(url,c.signal)
  requests[0].reject(Error('Late rejection'))
  await Promise.resolve()
  const fourth=runtime(url,c.signal)
  assert.equal(requests.length,2)
  const bytes=new Uint8Array([42])
  requests[1].resolve(bytes)
  assert.equal(await third,bytes)
  assert.equal(await fourth,bytes)
  assert.equal(await runtime(url,c.signal),bytes)
  assert.equal(requests.length,2)
})
test('a failed runtime request rejects every waiter and a retry fetches fresh bytes',async()=>{
  const url=new URL('https://local.test/pack.wasm')
  const signal=new AbortController().signal
  let calls=0
  const runtime=sharedRuntime(async()=>{
    if(++calls===1)throw Error('Network failed')
    return Uint8Array.of(1)
  })
  const results=await Promise.allSettled([runtime(url,signal),runtime(url,signal)])
  for(const item of results)assert.equal(item.reason.message,'Network failed')
  assert.deepEqual(await runtime(url,signal),Uint8Array.of(1))
  assert.equal(calls,2)
})

test('readback reservations span ports and are returned on replies, failure and shutdown',async t=>{
  const {pool,workers}=setup(t,{workers:1,maxReadbackBytes:2048})
  const a=pool.reserve(small),b=pool.reserve(small)
  const shot={op:'snapshot',value:true,id:1}
  a.postMessage(shot,[])
  assert.throws(()=>b.postMessage(shot,[]),/readback/)
  assert.equal(pool.stats().readbackBytes,2048)
  b.postMessage({...shot,value:false},[])
  const [left,right]=workers[0].ports
  const received=new Promise(resolve=>{a.onmessage=resolve})
  left.postMessage({id:1,error:'Canvas unavailable'})
  await received
  assert.equal(pool.stats().readbackBytes,0)
  assert.throws(()=>b.postMessage(shot,[{}]))
  assert.equal(pool.stats().readbackBytes,0)
  b.postMessage({...shot,id:2},[])
  const done=b.terminate()
  assert.equal(pool.stats().readbackBytes,2048)
  right.postMessage({released:true})
  await done
  assert.equal(pool.stats().readbackBytes,0)
  a.postMessage(shot,[])
  pool.close()
  assert.equal(pool.stats().readbackBytes,0)
})

test('zero readback budget leaves state snapshots available',t=>{
  for(const maxReadbackBytes of [-1,0.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1])
    assert.throws(()=>channels({maxReadbackBytes}),/budget/)
  const {pool}=setup(t,{maxReadbackBytes:0})
  const view=pool.reserve(small)
  assert.throws(()=>view.postMessage({id:1,op:'snapshot',value:true}),/readback/)
  view.postMessage({id:2,op:'snapshot',value:false})
  assert.equal(pool.stats().readbackBytes,0)
})

test('estimated draw time and cadence separate expensive views of equal area',async t=>{
  const {pool,workers}=setup(t,{workers:2})
  const admit=(drawUs,drawHz)=>pool.reserve(small,undefined,{drawUs,drawHz})
  const heavy=admit(2000,60)
  admit(2000,1)
  admit(1800,60)
  assert.deepEqual(workers.map(w=>w.ports.length),[1,2])
  const light=admit(20,1)
  assert.deepEqual(workers.map(w=>w.ports.length),[1,3])
  const done=light.terminate()
  workers[1].ports[2].postMessage({released:true})
  await done
  admit(500,60)
  admit(25,1)
  assert.deepEqual(workers.map(w=>w.ports.length),[2,4])
  const removal=heavy.terminate()
  workers[0].ports[0].postMessage({released:true})
  await removal
  admit(300,30)
  assert.deepEqual(workers.map(w=>w.ports.length),[3,4])
})

test('bad scheduling estimates fail before admission and never override pixel budgets',t=>{
  const {pool,workers}=setup(t,{maxPixels:512})
  for(const demand of [{},null,{drawUs:NaN,drawHz:1},{drawUs:1,drawHz:Infinity},
    {drawUs:0,drawHz:1},{drawUs:1,drawHz:-1},{drawUs:1e30,drawHz:1}]){
    assert.throws(()=>pool.reserve(small,undefined,demand),/demand/)
  }
  assert.equal(workers.length,0)
  const demand={drawUs:0.1,drawHz:0.001}
  pool.reserve(small,undefined,demand)
  assert.throws(()=>pool.reserve(small,undefined,demand),/maxPixels/)
})

test('replay the ten-view Chromium costs on both placements',t=>{
  const {pool}=setup(t,{workers:2})
  const us=[1483,440,5616,108,76800,934,75,537,128,1000]
  const runs=[72,36,72,37,1,36,37,36,37,1]
  const pixels=us.map(()=>pool.reserve(small).lane)
  pool.close()
  const other=channels({workers:2})
  const weighted=us.map((drawUs,i)=>other.reserve(small,undefined,
    {drawUs,drawHz:runs[i]/3}).lane)
  other.close()
  function busiest(lanes,costs){
    const totals=[0,0]
    lanes.forEach((lane,i)=>{totals[lane-1]+=costs[i]*runs[i]})
    return Math.max(...totals)
  }
  assert.equal(busiest(pixels,us),595439)
  assert.equal(busiest(weighted,us),420192)
  const later=[5164,115,18244,92,1600,2350,91,5046,1403,400]
  assert.equal(busiest(pixels,later),1742254)
  assert.equal(busiest(weighted,later),1317708)
})

test('exclusive reservations stay within the pool and never share a worker',async t=>{
  const {pool,workers}=setup(t,{workers:2,maxPixels:3*small.maxPixels})
  const owner=pool.reserve(small,undefined,undefined,true)
  const shared=pool.reserve(small)
  assert.throws(()=>pool.reserve(small,undefined,undefined,true),/worker limit/)
  const sibling=pool.reserve(small)
  assert.notEqual(owner.lane,shared.lane)
  assert.equal(sibling.lane,shared.lane)
  assert.deepEqual(workers.map(w=>w.ports.length),[1,2])
  assert.throws(()=>pool.reserve(small),/maxPixels/)
  await owner.terminate()
  assert.equal(pool.stats().workers,1)
  const replacement=pool.reserve(small,undefined,undefined,true)
  assert.notEqual(replacement.lane,owner.lane)
  assert.equal(pool.stats().workers,2)
  pool.close()
  assert.deepEqual(pool.stats(),empty)
})

test('an exclusive worker cannot silently become shared',t=>{
  const {pool,workers}=setup(t,{workers:1})
  assert.throws(()=>pool.reserve(small,undefined,undefined,'true'),/exclusive/)
  pool.reserve(small,undefined,undefined,true)
  assert.throws(()=>pool.reserve(small),/worker limit/)
  assert.equal(workers.length,1)
  assert.equal(pool.stats().views,1)
})

test('port allocation failure returns a new worker and keeps existing views alive',t=>{
  const {pool}=setup(t,{workers:2})
  pool.reserve(small)
  const before=pool.stats()
  const Original=globalThis.MessageChannel
  try{
    globalThis.MessageChannel=class{constructor(){throw Error('No ports')}}
    assert.throws(()=>pool.reserve(small,undefined,undefined,true),/No ports/)
    assert.deepEqual(pool.stats(),before)
  }finally{globalThis.MessageChannel=Original}
  pool.reserve(small,undefined,undefined,true)
  assert.equal(pool.stats().workers,2)
})
