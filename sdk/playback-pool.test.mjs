import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {channels,sharedRuntime} from './playback-pool.mjs'

const small={maxBytes:4096,maxDecodedBytes:8192,maxPixels:512}
const empty={workers:0,views:0,maxBytes:0,maxDecodedBytes:0,maxPixels:0}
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
  assert.deepEqual(pool.stats(),{workers:1,views:1,...small,maxPixels:900})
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
