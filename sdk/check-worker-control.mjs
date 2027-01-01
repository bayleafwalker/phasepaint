import assert from 'node:assert/strict'

// Appended only to the loopback test worker. The SDK needs neither
// cross-origin isolation nor shared memory. The barriers let us prove
// which side of a real message channel is stalled.
export function barriers(){
  const receive=self.onmessage
  const post=MessagePort.prototype.postMessage
  let flags
  self.onmessage=event=>{
    if(!event.data.barrier)return receive(event)
    flags=event.data.barrier
    self.postMessage('armed')
    if(event.data.block&&Atomics.wait(flags,0,0,30000)==='timed-out')Atomics.store(flags,0,-1)
  }
  MessagePort.prototype.postMessage=function(message,...args){
    const value=post.call(this,message,...args)
    if(flags&&message.result?.timing)Atomics.store(flags,1,1)
    return value
  }
}

export async function control(){
  const {playbackPool}=await import('./playback.mjs')
  const workers=[],Original=window.Worker
  window.Worker=class extends Original{
    constructor(...args){super(...args);workers.push(this)}
  }
  const pool=playbackPool({workers:2})
  const flags=new Int32Array(new SharedArrayBuffer(8))
  const arm=(worker,block)=>new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('Barrier worker unavailable')),15000)
    worker.addEventListener('message',()=>{clearTimeout(timeout);resolve()},{once:true})
    worker.postMessage({barrier:flags,block})
  })
  const open=(name,exclusive=false)=>pool.open(document.body.appendChild(document.createElement('canvas')),
    name+'.pp',{exclusive,trace:8,limits:{maxPixels:1024,maxBytes:1048576,maxDecodedBytes:16*1048576},
      request:{sample:310n,outputWidth:32,outputHeight:32}})
  function release(){
    const state=Atomics.exchange(flags,0,1)
    Atomics.notify(flags,0)
    return state
  }
  try{
    const [panorama,focus,sibling]=await Promise.all([open('pn'),open('lfb',true),open('lfd')])
    if(workers.length!==2||panorama.lane!==sibling.lane||focus.lane===sibling.lane)
      throw Error('Expected two shared views and one exclusive view')
    const start=performance.now()
    await Promise.all([focus,sibling].map(view=>view.playAt(start,{follow:true})))
    await arm(workers[0],true)
    const backlog=Promise.all(Array.from({length:32},()=>sibling.snapshot()))
    const overflow=await sibling.snapshot().then(()=>false,e=>/queue full/.test(e.message))
    if(!overflow)throw Error('Missing queue limit')
    let answered=false
    const blocked=sibling.pauseAt(start).then(state=>{answered=true;return state})
    const [free]=await Promise.all([focus.pauseAt(start),new Promise(resolve=>setTimeout(resolve,60))])
    if(answered||release()!==0)throw Error('Shared worker escaped its barrier')
    const {timing:shared}=await blocked
    await backlog
    const shots=await Promise.all([sibling,focus].map(async view=>{
      const {record,pixels,events}=await view.snapshot({pixels:true})
      return [[...record],btoa(String.fromCharCode(...pixels)),events]
    }))
    // Wait until the worker has actually posted the reply, then hold
    // the page thread so the reply cannot be delivered for another 60 ms.
    await arm(workers[1],false)
    Atomics.store(flags,1,0)
    const pending=focus.pause()
    const limit=performance.now()+5000
    while(!Atomics.load(flags,1))if(performance.now()>limit)throw Error('No worker reply')
    const until=performance.now()+60
    while(performance.now()<until){}
    const {timing:held}=await pending
    return JSON.stringify({shared,free:free.timing,held,shots})
  }finally{release();pool.close();window.Worker=Original}
}

export function verifyControl(json,compare){
  const {shared,free,held,shots}=JSON.parse(json)
  assert.ok(shared.dispatchMs>=50,'Worker stall missing from dispatch')
  assert.ok(held.replyMs>=50,'Page stall missing from reply')
  assert.deepEqual(shots[0].slice(1),shots[1].slice(1))
  for(const [i,name] of ['lfd','lfb'].entries()){
    assert.equal(Buffer.from(shots[i][0]).readBigUInt64LE(12),310n)
    compare(name,shots[i])
  }
  console.log('Control barrier timings',JSON.stringify({shared,free,held}))
}
