import assert from 'node:assert/strict'

// Run against installed SDK modules and the ordinary saved-view fixtures.
export async function checkPool(page,compare){
  const empty={workers:0,views:0,readbackBytes:0,maxPixels:0,maxBytes:0,maxDecodedBytes:0}
  const names=['lfb','lfd','pn','qfp1','qfp2',...Array(11).fill('lfb')]
  let life=0,pack=0
  page.on('request',req=>{
    if(req.url().endsWith('/life.wasm'))life++
    if(req.url().endsWith('/pack.wasm'))pack++
  })
  const count=await page.evaluate(async names=>{
    const {playbackPool}=await import('./playback.mjs')
    const limits={maxPixels:1024,maxBytes:1048576,maxDecodedBytes:16*1048576}
    const canvas=()=>document.body.appendChild(document.createElement('canvas'))
    const open=(i,source=names[i]+'.pp',extra={})=>pool.open(canvas(),source,{limits,
      request:{sample:BigInt(i*671),outputWidth:32,outputHeight:32},...extra})
    window.pool=playbackPool({workers:2,maxViews:16,maxPixels:16384,maxDecodedBytes:256*1048576})
    window.views=await Promise.all(names.map((_,i)=>open(i)))
    window.reopen=open
    return pool.stats()
  },names)
  assert.deepEqual(count,{workers:2,views:16,readbackBytes:0,maxPixels:16384,maxBytes:16*1048576,maxDecodedBytes:256*1048576})
  assert.equal(page.workers().length,2)
  assert.equal(life,2,'One Lifeblood module download per worker')
  assert.equal(pack,2,'One indexed module download per worker')
  await assert.rejects(page.evaluate(()=>reopen(0)),/view limit/)
  const shots=await page.evaluate(async()=>{
    await Promise.all(views.map((view,i)=>view.set({sample:BigInt(1597*i),outputWidth:32,outputHeight:32})))
    const all=Promise.all(views.map(async view=>{
      const {record,pixels,events}=await view.snapshot({pixels:true})
      return [Array.from(record),btoa(String.fromCharCode(...pixels)),events]
    }))
    const overflow=views[0].snapshot({pixels:true}).then(()=>false,e=>/readback/.test(e.message))
    const [frames,rejected]=await Promise.all([all,overflow])
    if(!rejected||pool.stats().readbackBytes)throw Error('Readback accounting failed')
    return frames
  })
  for(const [i,shot] of shots.entries()){
    assert.equal(Buffer.from(shot[0]).readBigUInt64LE(12),BigInt(1597*i))
    compare(names[i],shot)
  }
  await assert.rejects(page.evaluate(()=>views[0].set({outputWidth:33,outputHeight:32})),/budget|limit/i)
  const isolation=await page.evaluate(async()=>{
    const frozen=await views[2].snapshot()
    await views[0].play()
    await new Promise(resolve=>setTimeout(resolve,300))
    const paused=await views[0].pause()
    const still=await views[2].snapshot()
    const done=views[1].close()
    const during=pool.stats()
    await done
    return {frozen,paused,still,during,after:pool.stats()}
  })
  assert.deepEqual(isolation.frozen,isolation.still)
  assert.ok(isolation.paused.draws>2)
  assert.equal(isolation.during.views,16)
  assert.equal(isolation.after.views,15)
  await assert.rejects(page.evaluate(()=>reopen(1,new Uint8Array(4))))
  assert.equal(await page.evaluate(()=>pool.stats().views),15)
  await page.evaluate(async()=>{
    views[1]=await reopen(1)
    await Promise.all(views.map(v=>v.close()))
    pool.close()
  })
  assert.deepEqual(await page.evaluate(()=>pool.stats()),empty)
  await assert.rejects(page.evaluate(()=>reopen(0)),/pool closed/)
  const placement=await page.evaluate(async()=>{
    const {playbackPool}=await import('./playback.mjs')
    window.pool=playbackPool({workers:2})
    try{
      const demand=[{drawUs:2200,drawHz:30},{drawUs:200,drawHz:1},{drawUs:2000,drawHz:30}]
      const group=await Promise.all(demand.map((d,i)=>reopen(i,undefined,{trace:2,demand:d})))
      await group[2].set({sample:2n,outputWidth:32,outputHeight:32})
      const {startup,drawUs}=await group[2].snapshot()
      const at=performance.now()+60000
      const armed=await Promise.all(group.map(view=>view.playAt(at)))
      const paused=await Promise.all(group.map(view=>view.pause()))
      for(const [i,state] of armed.entries()){
        if(!state.playing||state.record.some((v,j)=>v!==paused[i].record[j]))
          throw Error('Future start advanced early')
      }
      const past=performance.now()
      await new Promise(resolve=>setTimeout(resolve,200))
      const late=await Promise.all(group.map(view=>view.playAt(past)))
      return {ids:group.map(view=>view.lane),startup,drawUs,advanced:late.map((state,i)=>
        Number(new DataView(state.record.buffer,state.record.byteOffset).getBigUint64(12,true)-
          new DataView(paused[i].record.buffer,paused[i].record.byteOffset).getBigUint64(12,true))/group[i].info.hz)}
    }finally{pool.close()}
  })
  assert.deepEqual(placement.ids,[1,2,2])
  assert.equal(placement.drawUs.length,2)
  for(const elapsed of placement.advanced)assert.ok(elapsed>=0.1)
  for(const ms of [...placement.drawUs,placement.startup.dispatchMs,placement.startup.sourceMs,
    placement.startup.decodeMs])assert.ok(Number.isFinite(ms)&&ms>=0)
  // Keep the second response pending while the first view stays live.
  // An abort must reach the fetch inside the shared worker.
  const {promise,resolve}=Promise.withResolvers()
  await page.route('**/pending.pp',route=>resolve(route))
  await page.evaluate(async()=>{
    const {playbackPool}=await import('./playback.mjs')
    window.pool=playbackPool({workers:1,maxViews:2})
    window.survivor=await reopen(0)
    window.abortOpen=new AbortController()
    window.waiting=reopen(1,'pending.pp',{signal:abortOpen.signal})
      .then(()=> 'unexpected success',e=>e.name)
  })
  const pending=await promise
  try{
    assert.equal(await page.evaluate(()=>pool.stats().views),2)
    assert.equal(await page.evaluate(async()=>{
      abortOpen.abort()
      return Promise.race([waiting,new Promise(resolve=>setTimeout(()=>resolve('timeout'),5000))])
    }),'AbortError')
    assert.equal(await page.evaluate(()=>pool.stats().views),1)
    const shot=await page.evaluate(async()=>{
      window.player=survivor
      await survivor.set({sample:310n,outputWidth:32,outputHeight:32})
      return capture()
    })
    compare('lfb',shot)
    const closed=await page.evaluate(async()=>{
      const active=survivor.snapshot().then(()=>false,()=>true)
      pool.close()
      return [await active,pool.stats()]
    })
    assert.deepEqual(closed,[true,empty])
    await assert.rejects(page.evaluate(()=>survivor.play()),/closed/)
  }finally{await pending.abort().catch(()=>{})}
  console.log('16 mixed views, two workers, native pixels, isolation and released budgets matched')
}
