import assert from 'node:assert/strict'

// Standalone function serialized to the benchmark page. Four siblings
// keep playing while a paused layered view is scrubbed and reframed.
export async function editRun({seconds,requests}){
  const [focus,...others]=window.players
  const start=performance.now()
  await Promise.all(others.map(v=>v.play()))
  const started=performance.now()
  const edits=[]
  for(const request of requests){
    const due=started+edits.length*1000/30
    const wait=due-performance.now()
    if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait))
    const sent=performance.now()
    const {record,events,timing,draws}=await focus.set(request)
    edits.push({record:[...record],events,timing,draws,lagMs:Math.max(0,sent-due)})
  }
  const remaining=started+seconds*1000-performance.now()
  if(remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining))
  const stopping=performance.now(),commands=[]
  const pauseMs=await Promise.all(window.players.map(async(v,i)=>{
    commands[i]=(await v.pause()).timing
    return performance.now()-stopping
  }))
  return {edits,commands,pauseMs,playMs:started-start,elapsedMs:performance.now()-start}
}

export function editRequests(seconds){
  return Array.from({length:seconds*30},(_,i)=>({
    sample:BigInt(i*17),outputWidth:256,outputHeight:140,
    viewport:{x:i%25,y:Math.floor(i/3)%9,width:72,height:40},
    phases:{turn:[i%30,30],swell:[(i*7)%29,29]}
  }))
}

export function checkEdits(seconds,edits,scene,renderer,shot){
  const requests=editRequests(seconds)
  assert.equal(edits.length,requests.length)
  assert.equal(shot.draws,requests.length+1)
  for(const [i,request] of requests.entries()){
    const {record,events,draws,timing,lagMs}=edits[i]
    assert.equal(draws,i+2)
    assert.equal(shot.samples[i+1],request.sample)
    assert.deepEqual(record,[...scene.save(request)])
    assert.deepEqual(events,renderer.events(request))
    for(const n of [lagMs,timing.dispatchMs,timing.serviceMs,timing.replyMs,timing.roundTripMs])
      assert.ok(Number.isFinite(n)&&n>=0)
  }
  assert.deepEqual(shot.record,edits.at(-1).record)
  const summary={}
  for(const key of ['dispatchMs','serviceMs','replyMs','roundTripMs','lagMs']){
    const values=edits.map(e=>key==='lagMs'?e.lagMs:e.timing[key]).sort((a,b)=>a-b)
    const at=p=>values[Math.ceil(values.length*p)-1]
    summary[key]={median:at(.5),p95:at(.95),max:at(1)}
  }
  return {edits:requests.length,...summary}
}
