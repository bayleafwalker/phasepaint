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
      const reply=error=>this.onmessage({data:{id,error,result:{op,value}}})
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

test('drag previews keep only the latest waiting request and preserve explicit edit order',async t=>{
  const {jobs,view}=await stalled(t)
  const drag=Array.from({length:100},(_,sample)=>view.preview({sample}))
  assert.equal(jobs.length,1)
  assert.deepEqual(await Promise.all(drag.slice(1,-1)),Array(98).fill(null))
  jobs.shift().reply()
  assert.equal((await drag[0]).value.sample,0)
  assert.equal(jobs.length,1)
  assert.equal(jobs[0].value.sample,99)
  const input={sample:100}
  const next=view.preview(input)
  input.sample=200
  const commit=view.set({sample:101})
  const read=view.snapshot()
  assert.deepEqual(jobs.map(j=>j.value),[{sample:99},{sample:100},{sample:101},false])
  for(const job of jobs.splice(0))job.reply()
  assert.equal((await drag.at(-1)).value.sample,99)
  assert.equal((await next).value.sample,100)
  assert.equal((await commit).value.sample,101)
  assert.equal((await read).op,'snapshot')
})

test('drag previews reject on shutdown and do not replace a waiting edit on clone failure',async t=>{
  const {jobs,view}=await stalled(t)
  const results=Promise.allSettled([view.preview({sample:1}),view.preview({sample:2})])
  await assert.rejects(view.preview({bad:()=>{}}),{name:'DataCloneError'})
  view.close()
  assert.equal(jobs.length,1)
  for(const result of await results)assert.match(result.reason.message,/closed/)
  await assert.rejects(view.preview({sample:3}),/closed/)
})

test('a rejected in-flight preview releases the newest candidate',async t=>{
  const {jobs,view}=await stalled(t)
  const bad=view.preview({sample:-1})
  const next=view.preview({sample:1})
  jobs.shift().reply('Invalid sample')
  await assert.rejects(bad,/Invalid sample/)
  assert.equal(jobs.length,1)
  jobs.shift().reply()
  assert.equal((await next).value.sample,1)
})

test('drag bursts cross explicit edits without an earlier completion draining a later preview',async t=>{
  const {jobs,view}=await stalled(t)
  const a=view.preview(1),b=view.preview(2),c=view.set(3)
  const d=view.preview(4)
  jobs.shift().reply()
  await a
  assert.deepEqual(jobs.map(j=>j.value),[2,3])
  const e=view.preview(5)
  assert.equal(await d,null)
  jobs.shift().reply()
  await b
  assert.deepEqual(jobs.map(j=>j.value),[3,5])
  for(const job of jobs.splice(0))job.reply()
  assert.equal((await c).value,3)
  assert.equal((await e).value,5)
})
