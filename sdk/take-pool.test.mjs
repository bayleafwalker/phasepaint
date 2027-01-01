import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {channels} from './playback-pool.mjs'

const cap=8*1024*1024
const limits={maxBytes:4096,maxDecodedBytes:8192,maxPixels:512}
function setup(t,settings){
  const workers=[],original=globalThis.Worker
  globalThis.Worker=class{
    ports=[]
    constructor(){workers.push(this)}
    postMessage({value}){
      if(this.fail){value.close();throw Error('Connection failed')}
      this.ports.push(value)
    }
    terminate(){for(const port of this.ports)port.close()}
  }
  const pool=channels(settings)
  t.after(()=>{
    pool.close()
    if(original===undefined)delete globalThis.Worker
    else globalThis.Worker=original
  })
  return {pool,workers,open:(bytes,exclusive=false)=>pool.reserve(limits,undefined,undefined,exclusive,bytes)}
}

test('invalid take budgets and charges fail before allocating workers',t=>{
  const invalid=[-1,0.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,null,'12']
  for(const maxTakeBytes of invalid)assert.throws(()=>channels({maxTakeBytes}),/budget/)
  const {workers,open,pool}=setup(t,{maxTakeBytes:2*cap})
  for(const amount of [...invalid,cap+1])assert.throws(()=>open(amount),/take/i)
  assert.equal(workers.length,0)
  open(cap)
  open(cap)
  assert.equal(pool.stats().takeBytes,2*cap)
  assert.throws(()=>open(1),/maxTakeBytes/)
})

test('zero take budget leaves untimed views available',t=>{
  const {pool,open,workers}=setup(t,{maxTakeBytes:0})
  assert.throws(()=>open(1),/maxTakeBytes/)
  assert.equal(workers.length,0)
  pool.reserve(limits)
  open(0)
  assert.equal(pool.stats().views,2)
  assert.equal(pool.stats().takeBytes??0,0)
})

test('default take budget spans exclusive and shared lanes and recovers after failure',t=>{
  const {pool,open,workers}=setup(t,{workers:2})
  open(cap-1,true)
  open(1)
  assert.throws(()=>open(1),/maxTakeBytes/)
  workers[0].onmessageerror()
  assert.equal(pool.stats().takeBytes,1)
  open(cap-1)
  assert.equal(pool.stats().takeBytes,cap)
  pool.close()
  assert.equal(pool.stats().takeBytes??0,0)
})

test('closing a shared port returns take bytes only once release is acknowledged',async t=>{
  const {pool,open,workers}=setup(t,{workers:1,maxTakeBytes:10})
  const first=open(7)
  open(3)
  const port=workers[0].ports[0],ack=once(port,'message')
  const done=first.terminate()
  assert.equal((await ack)[0].op,'close')
  assert.equal(pool.stats().takeBytes,10)
  assert.throws(()=>open(1),/maxTakeBytes/)
  port.postMessage({released:true})
  await done
  assert.equal(pool.stats().takeBytes,3)
  workers[0].fail=true
  assert.throws(()=>open(7),/Connection failed/)
  assert.equal(pool.stats().takeBytes,3)
  workers[0].fail=false
  open(7)
  await first.terminate()
  assert.equal(pool.stats().takeBytes,10)
})

test('silent lane times out and releases all reservations without disturbing other lanes',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {pool,open,workers}=setup(t,{workers:2,responseTimeoutMs:50})
  const first=open(3),other=open(5),third=open(7)
  const errors=[]
  await new Promise(resolve=>{
    other.onmessage=resolve
    workers[1].ports[0].postMessage({id:0})
  })
  first.onerror=third.onerror=e=>errors.push(e.message)
  t.mock.timers.tick(50)
  assert.equal(errors.length,2)
  assert.ok(errors.every(e=>/timed out/.test(e)))
  assert.equal(pool.stats().takeBytes,5)
  assert.equal(pool.stats().views,1)
  await other.terminate()
})

test('timer covers stalled release after close on a shared lane',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {pool,open,workers}=setup(t,{workers:1,responseTimeoutMs:60})
  const a=open(4),b=open(5)
  await Promise.all([a,b].map((endpoint,i)=>new Promise(resolve=>{
    endpoint.onmessage=resolve
    workers[0].ports[i].postMessage({id:0})
  })))
  const released=a.terminate()
  t.mock.timers.tick(60)
  assert.equal(pool.stats().views,0)
  await released
})

test('fresh requests cannot extend the oldest outstanding deadline',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let now=0
  t.mock.method(performance,'now',()=>now)
  const {pool,open,workers}=setup(t,{workers:1,responseTimeoutMs:100})
  const view=open(4)
  const reply=id=>new Promise(resolve=>{
    view.onmessage=resolve
    workers[0].ports[0].postMessage({id})
  })
  await reply(0)
  view.postMessage({id:1,op:'snapshot',value:true})
  now=40
  t.mock.timers.tick(40)
  view.postMessage({id:2,op:'snapshot',value:true})
  now=60
  t.mock.timers.tick(20)
  await reply(1)
  assert.equal(pool.stats().readbackBytes,4*limits.maxPixels)
  now=139
  t.mock.timers.tick(79)
  view.postMessage({id:3,op:'pause'})
  assert.equal(pool.stats().views,1)
  t.mock.timers.tick(1)
  assert.equal(pool.stats().views,0)
  assert.equal(pool.stats().readbackBytes,0)
})

test('timeout requires a bounded integral duration',()=>{
  for(const responseTimeoutMs of [-1,0.5,NaN,Infinity,'10',2147483648])
    assert.throws(()=>channels({responseTimeoutMs}),/timeout/)
})
