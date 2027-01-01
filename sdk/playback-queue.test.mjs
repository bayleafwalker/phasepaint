import test from 'node:test'
import assert from 'node:assert/strict'
import {playback} from './playback.mjs'

// Retain posted messages until the test explicitly releases the worker.
async function stalled(t){
  const prior={document:globalThis.document,Worker:globalThis.Worker}
  const jobs=[],errors=[]
  globalThis.document=Object.assign(new EventTarget(),{hidden:false})
  globalThis.Worker=class{
    constructor(){queueMicrotask(()=>this.onmessage({data:{id:0}}))}
    postMessage({id,op,value}){
      const reply=()=>this.onmessage({data:{id,result:{op,value}}})
      if(id<=3)queueMicrotask(reply)
      else jobs.push({op,value,reply})
    }
    terminate(){}
  }
  let view
  t.after(()=>{
    view?.close()
    for(const [key,value] of Object.entries(prior)){
      if(value===undefined)delete globalThis[key]
      else globalThis[key]=value
    }
  })
  view=await playback({transferControlToOffscreen:()=>({})},Uint8Array.of(1),
    {thread:'worker',onError:e=>errors.push(e)})
  const hide=value=>{
    document.hidden=value
    document.dispatchEvent(new Event('visibilitychange'))
  }
  return {jobs,errors,view,hide}
}

test('a full draw queue leaves room for pause and the last visibility state',async t=>{
  const {jobs,errors,view,hide}=await stalled(t)
  const draws=Promise.allSettled(Array.from({length:32},(_,i)=>view.set(i)))
  await assert.rejects(view.set(32),/queue full/)
  const pause=view.pause()
  const paused=Promise.allSettled([pause])
  await assert.rejects(view.pause(),/queue full/)
  hide(true)
  for(let i=0;i<100;i++)hide(i%2!==0)
  hide(false)
  await Promise.resolve()
  assert.equal(jobs.length,34)
  assert.deepEqual(jobs.slice(-2).map(j=>j.op),['pause','hidden'])
  assert.equal(jobs.at(-1).value,true)
  while(jobs.length)jobs.shift().reply()
  assert.ok((await draws).every(r=>r.status==='fulfilled'))
  assert.equal((await paused)[0].status,'fulfilled')
  assert.deepEqual(jobs.map(j=>j.value),[false])
  jobs.shift().reply()
  await Promise.resolve()
  assert.deepEqual(errors,[])
  const next=view.play()
  jobs.shift().reply()
  assert.equal((await next).op,'play')
})
