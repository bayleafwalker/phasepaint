import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openEdition} from '../request.mjs'
import {painting} from './painting.mjs'
import {openRegions,openStaticRegions,packRegions,rangeSource,splitRegions} from './regions.mjs'

const source=painting(),bytes=await packRegions(source)
const water={viewport:{x:23920,y:18360,width:10240,height:5600},outputWidth:256,outputHeight:140}
const whole={viewport:{x:0,y:0,width:68800,height:28800},outputWidth:430,outputHeight:180}
const local=data=>({length:data.length,read:(start,n)=>data.subarray(start,start+n)})
const last=(1n<<64n)-1n

test('offline subsets preserve ordering, off-view sources and unrestricted clock changes',async()=>{
  const provider=local(bytes)
  const log=[]
  let online=true
  const reader=await openRegions({...provider,read(start,n){
    assert.ok(online)
    assert.ok(start>=0&&start+n<=bytes.length)
    log.push([start,n])
    return provider.read(start,n)
  }})
  const scene=await openEdition(source),full=await scene.createRenderer()
  const queries=[water,whole]
  for(let i=1;i<=16;i++)queries.push({viewport:{x:i*4519%61000,y:i*7177%23600,width:6325,height:5139},
    outputWidth:131,outputHeight:81})
  for(const q of queries){
    const saved=await reader.region({...q,sample:last,phases:{tide:[1,3]}})
    online=false
    const copy=await reader.region(q)
    assert.equal(copy.stats.reads,0)
    assert.deepEqual(copy.media,saved.media)
    if(q===water){
      assert.ok(saved.stats.reads<saved.stats.pages)
      assert.ok(saved.stats.bytes+reader.initial<bytes.length/3)
      console.log('reflection',reader.initial,saved.stats,'total',bytes.length)
    }
    if(q===whole)assert.ok(Buffer.from(saved.media).equals(source))
    const cut=await openEdition(saved.media),r=await cut.createRenderer()
    const requests=[cut.restore(saved.record),q,{...q,sample:553n,phases:{boat:[1,2]}},
      {...q,sample:1n<<57n,outputWidth:93,outputHeight:53}]
    for(const request of requests){
      const expected=full.draw(request)
      assert.ok(Buffer.from(expected).equals(Buffer.from(r.draw(request))))
      assert.equal(r.nextChange(request),full.nextChange(request))
    }
    cut.close();r.close()
    online=true
  }
  assert.equal(log.reduce((n,[,size])=>n+size,0),bytes.length)
  reader.clear()
  assert.ok((await reader.region(water)).stats.reads>0)
  full.close();scene.close()
})

test('budgets, exact lengths, damaged pages, retries and simultaneous requests',async()=>{
  const {stats}=await (await openRegions(local(bytes))).region(water)
  const bad=bytes.slice()
  bad[16]^=1
  await assert.rejects(openRegions(local(bad)),/Damaged/)
  await assert.rejects(openRegions(local(bytes.subarray(0,-1))),/index/)
  await assert.rejects(openRegions({...local(bytes),read:()=>bytes}),/oversized/)
  for(const policy of [{maxReadBytes:stats.bytes-1},{maxDecodedBytes:stats.expanded-1}]){
    let reads=0
    const book=await openRegions({length:bytes.length,read(i,n){reads++;return bytes.slice(i,i+n)}},policy)
    await assert.rejects(book.region(water),/budget/)
    await assert.rejects(book.region({...water,phases:{boat:[1,0]}}),/PR01/)
    await assert.rejects(book.region(water,{maxPixels:10}),/budget/)
    assert.equal(reads,2)
  }
  let broken=false
  const book=await openRegions({length:bytes.length,read(i,n){
    const b=bytes.slice(i,i+n)
    if(broken)b[0]^=1
    return b
  }},{maxCacheBytes:0})
  broken=true
  await assert.rejects(book.region(water),/Damaged/)
  broken=false
  const q=structuredClone(water)
  const pending=book.region(q)
  q.viewport.x=0
  await assert.rejects(book.region(water),/progress/)
  assert.throws(()=>book.clear(),/progress/)
  const got=await pending
  assert.deepEqual(got.viewport,water.viewport)
  assert.equal(got.stats.cached,0)
  assert.equal((await book.region(water)).stats.transferred,stats.bytes)
})

test('range sources require an exact partial response',async()=>{
  for(const [status,range,size,headers] of [
    [200,'bytes 0-15/80',16,{}],[206,'bytes 1-16/80',16,{}],
    [206,'bytes 0-15/80',16,{'content-length':'80'}],
    [206,'bytes 0-15/80',16,{'content-encoding':'gzip'}],
    [206,'bytes 0-15/80',15,{}],[206,'bytes 0-15/80',17,{}]
  ]){
    const src=rangeSource(80,()=>new Response(new Uint8Array(size),{status,headers:{'content-range':range,...headers}}))
    await assert.rejects(src.read(0,16),/range response/)
  }
})

test('a source can reach reflected water only after both motion and ripple displacements',async()=>{
  const noise=Array.from({length:64},(_,i)=>[0,0,i+100,1,i+101,2])
  const data=['edge',200,100,24,[['wind',2],['wave',2]],[[0xffffff,0xffffff,0,0,255,-1,0]],
    [[0,0,[0,0,10,0],[[0,0,20,20,21,21]]]],[50,1,6,1],[[-1,0,[0,0],noise]]]
  const original=new TextEncoder().encode('PN01'+JSON.stringify(data))
  const reader=await openRegions(local(await packRegions(original,{pageShapes:16})))
  const full=await openEdition(original),r=await full.createRenderer()
  for(const x of [21,39]){
    const q={viewport:{x,y:79,width:1,height:1}}
    const saved=await reader.region(q)
    const cut=await openEdition(saved.media),draw=await cut.createRenderer()
    const colors=new Set()
    for(const wind of [0,1])for(const wave of [0,1]){
      const request={...q,phases:{wind:[wind,2],wave:[wave,2]}}
      const pixel=draw.draw(request)
      assert.deepEqual(pixel,r.draw(request))
      colors.add(pixel[0])
    }
    assert.equal(colors.size,2)
    draw.close();cut.close()
  }
  r.close();full.close()
})

test('whole-file delivery rejects missing and oversized files and retries the same region',async()=>{
  const files=await splitRegions(bytes)
  const serve=name=>new Response(files.get(name))
  await assert.rejects(openStaticRegions(()=>new Response(new Uint8Array(19))),/directory/)
  await assert.rejects(openStaticRegions(serve,{maxReadBytes:100}),/Oversized/)
  let failure=404
  const book=await openStaticRegions(name=>{
    if(name==='index.bin'||!failure)return serve(name)
    if(failure===404)return new Response('missing',{status:404})
    return new Response(new Uint8Array(files.get(name).length+1))
  })
  await assert.rejects(book.region(water),/response/)
  failure=1
  await assert.rejects(book.region(water),/Oversized/)
  failure=0
  const expected=await (await openRegions(local(bytes))).region(water)
  const actual=await book.region(water)
  assert.deepEqual(actual.media,expected.media)
  assert.deepEqual(actual.record,expected.record)
  assert.equal(actual.stats.transferred,expected.stats.transferred)
  assert.equal((await book.region(water)).stats.reads,0)
})

test('grouped reads charge unused neighbours, obey concurrency and reuse only complete validated files',async()=>{
  const files=await splitRegions(bytes,{groupPages:6})
  let active=0,peak=0,total=0
  const serve=async name=>{
    peak=Math.max(peak,++active)
    await new Promise(resolve=>setTimeout(resolve,1))
    active--
    total+=files.get(name).length
    return new Response(files.get(name))
  }
  const exact=await (await openRegions(local(bytes))).region(water)
  const book=await openStaticRegions(serve,{concurrency:3})
  const got=await book.region(water)
  assert.equal(peak,3)
  assert.deepEqual(got.media,exact.media)
  assert.deepEqual(got.record,exact.record)
  assert.ok(got.stats.transferred>exact.stats.transferred)
  assert.equal(got.stats.transferred,total-files.get('index.bin').length)
  assert.equal(got.stats.cached,got.stats.transferred)
  assert.equal((await book.region(water)).stats.reads,0)
  const limited=await openStaticRegions(serve,{maxReadBytes:got.stats.transferred-1})
  const before=total
  await assert.rejects(limited.region(water),/Transfer budget/)
  assert.equal(total,before)
  const small=await openStaticRegions(serve,{maxCacheBytes:8192})
  assert.ok((await small.region(water)).stats.cached<=8192)
  assert.ok((await small.region(water)).stats.reads>0)
  await assert.rejects(splitRegions(bytes,{groupPages:65}),/pages per file/)
  await assert.rejects(openStaticRegions(serve,{concurrency:9}),/index/)
})

test('superseded grouped requests cannot evict an offline view or publish stale pages',async()=>{
  const files=await splitRegions(bytes,{groupPages:6})
  let release,late,active=0,peak=0,online=true
  const serve=async(name,signal)=>{
    assert.ok(online)
    peak=Math.max(peak,++active)
    try{
      if(name!=='index.bin'&&!release){
        late=signal
        await new Promise(done=>{release=done})
      }
      return new Response(files.get(name))
    }finally{active--}
  }
  const book=await openStaticRegions(serve,{concurrency:2,maxCacheBytes:50000})
  const controller=new AbortController()
  const pending=book.region(whole,{},{signal:controller.signal})
  while(!release)await new Promise(done=>setImmediate(done))
  controller.abort()
  assert.equal(late.aborted,true)
  const next=await book.region(water)
  assert.equal(peak,2)
  release()
  await assert.rejects(pending,{name:'AbortError'})
  online=false
  const again=await book.region(water)
  assert.equal(again.stats.reads,0)
  assert.deepEqual(again.media,next.media)
})

test('portable cuts bind coverage to the edition across playback, deadlines and saved views',async()=>{
  const book=await openRegions(local(bytes))
  const {media,record}=await book.region(water,{},{portable:true})
  const scene=await openEdition(media),renderer=await scene.createRenderer()
  const master=await openEdition(source),full=await master.createRenderer()
  assert.deepEqual(scene.info.coverage,water.viewport)
  assert.ok(Object.isFrozen(scene.info.coverage))
  const sub={...water,viewport:{x:24000,y:19000,width:9000,height:4500},sample:last,phases:{boat:[1,2]}}
  for(const q of [scene.restore(record),sub]){
    const view=scene.restore(scene.save(q))
    assert.deepEqual(renderer.draw(view),full.draw(view))
    assert.equal(renderer.nextChange(view),full.nextChange(view))
    scene.preflightPlayback(view)
  }
  for(const change of [{x:23919},{y:18359},{width:10241},{height:5601}]){
    const q={...water,viewport:{...water.viewport,...change}}
    assert.throws(()=>scene.save(q))
    assert.throws(()=>scene.fitPlayback(q))
    for(const method of ['draw','updatePanorama','estimate','playback','nextChange']){
      assert.throws(()=>renderer[method](q),/coverage/)
    }
    assert.throws(()=>renderer.nextChange({...q,sample:last}),/coverage/)
  }
  const raw=media.subarray(new DataView(media.buffer,media.byteOffset).getUint32(36,true))
  await assert.rejects(packRegions(raw),/partial/)
  for(const [offset,value] of [[4,0xffffffff],[8,28800],[12,0],[16,0],[20,0]]){
    const bad=raw.slice()
    new DataView(bad.buffer).setUint32(offset,value,true)
    await assert.rejects(openEdition(bad))
  }
  const damaged=media.slice()
  damaged[damaged.length-1]^=1
  await assert.rejects(openEdition(damaged))
  await assert.rejects(openEdition(raw,{limits:{maxDecodedBytes:raw.length-1}}))
  renderer.close();scene.close();full.close();master.close()
})

test('PS01 stores each page once and preserves every reflected source across a seam',async()=>{
  const reader=await openRegions(local(bytes))
  const a={...water.viewport,width:5600},b={...water.viewport,x:29040,width:5120}
  const archive=await reader.archive([a,b])
  const single=await reader.archive([water.viewport])
  assert.equal(archive.length,single.length+16)
  await assert.rejects(reader.archive([a,b],{maxBytes:archive.length-1}),/budget/)
  const saved=await openRegions(local(archive))
  assert.deepEqual(saved.coverage,[a,b])
  const req={...water,sample:last,phases:{boat:[1,2],tide:[1,3]}}
  const probe=await saved.region(req)
  assert.deepEqual(probe.media,(await reader.region(req)).media)
  assert.deepEqual(probe.record,(await reader.region(req)).record)
  const nested=await saved.archive([water.viewport])
  assert.deepEqual(nested,single)
  await assert.rejects(saved.region(whole),{code:'PP_NO_COVERAGE'})
  const damaged=archive.slice()
  damaged[16]^=1
  await assert.rejects(openRegions(local(damaged)),/coverage/)
  await assert.rejects(openRegions(local(archive.subarray(0,-1))),/length/)
  const missing=await openRegions(local(await reader.archive([{...a,width:5119},b])))
  await assert.rejects(missing.region(water),{code:'PP_NO_COVERAGE'})
  await assert.rejects(missing.archive([water.viewport]),{code:'PP_NO_COVERAGE'})
  const hole=await openRegions(local(await reader.archive([{...a,width:5119},b,
    {...water.viewport,height:2000},{...water.viewport,y:20361,height:3599}])))
  await assert.rejects(hole.region(water),{code:'PP_NO_COVERAGE'})
  const grid=await openRegions(local(await reader.archive([{...a,width:5119},b,
    {...water.viewport,height:2001},{...water.viewport,y:20361,height:3599}])))
  assert.deepEqual((await grid.region(req)).media,probe.media)
})

test('archive planning needs only the directory and charges stored pages once',async()=>{
  let reads=0
  const reader=await openRegions({length:bytes.length,read:(at,n)=>{reads++;return bytes.subarray(at,at+n)}})
  const boxes=[{...water.viewport,width:5170},{...water.viewport,x:29040,width:5120},water.viewport]
  const plans=boxes.map((_,i)=>reader.planArchive(boxes.slice(0,i+1)))
  const report=plans.at(-1)
  assert.equal(reads,2)
  assert.equal(report.costs[2].addedBytes,16)
  assert.equal(report.costs[2].exclusiveBytes,16)
  assert.equal(report.bytes-report.headerBytes,report.sharedBytes)
  assert.ok(report.reflectionBytes>0)
  assert.equal(report.transferBytes,report.sharedBytes)
  await assert.rejects(reader.archive(boxes,{maxBytes:report.bytes-1}),/budget/)
  assert.equal(reads,2)
  const output=await reader.archive(boxes,{maxBytes:report.bytes})
  assert.equal(output.length,report.bytes)
  assert.equal(reader.planArchive(boxes).transferBytes,0)
  for(const [i,p] of plans.entries()){
    const archived=await reader.archive(boxes.slice(0,i+1))
    assert.equal(p.bytes,archived.length)
    if(i)assert.equal(p.costs[i].addedBytes,p.bytes-plans[i-1].bytes)
    if(i)for(const [j,c] of p.costs.entries()){
      const remaining=boxes.slice(0,i+1).filter((_,k)=>k!==j)
      assert.equal(c.exclusiveBytes,p.bytes-(await reader.archive(remaining)).length)
    }
  }
  const grouped=await splitRegions(bytes,{groupPages:8})
  let transfer=0
  const staticBook=await openStaticRegions(async name=>{
    const data=grouped.get(name)
    if(name!=='index.bin')transfer+=data.length
    return new Response(data)
  })
  const estimate=staticBook.planArchive(boxes)
  assert.equal(transfer,0)
  assert.deepEqual(await staticBook.archive(boxes),output)
  assert.equal(transfer,estimate.transferBytes)
  assert.ok(transfer>estimate.bytes-estimate.headerBytes)
})

test('coverage repair partitions exactly the missing pixels in every 3 by 3 mask',async()=>{
  const {uncovered,coversUnion}=await import('./coverage.mjs')
  const target={x:3999997,y:0,width:3,height:3}
  for(let mask=0;mask<512;mask++){
    const pieces=[]
    for(let i=0;i<9;i++)if(mask&(1<<i))
      pieces.push({x:target.x+i%3,y:Math.floor(i/3),width:1,height:1})
    const gaps=uncovered(pieces,target)
    assert.equal(gaps.length===0,coversUnion(pieces,target))
    let repaired=mask
    for(const g of gaps)for(let y=g.y;y<g.y+g.height;y++)for(let x=g.x;x<g.x+g.width;x++){
      const bit=1<<(y*3+x-target.x)
      assert.equal(repaired&bit,0)
      repaired|=bit
    }
    assert.equal(repaired,511)
  }
  assert.throws(()=>uncovered([], {...target,width:4}))
})

test('simplification preserves the exact union including a one-pixel hole',async()=>{
  const {compactCoverage,uncovered}=await import('./coverage.mjs')
  const target={x:0,y:0,width:3,height:3}
  for(let mask=1;mask<512;mask++){
    const pieces=[]
    for(let i=0;i<9;i++)if(mask&(1<<i))
      pieces.push({x:i%3,y:Math.floor(i/3),width:1,height:1})
    const compact=compactCoverage([...pieces,...pieces])
    assert.deepEqual(uncovered(compact,target),uncovered(pieces,target))
    assert.ok(compact.length<=pieces.length)
    if(mask===511)assert.deepEqual(compact,[target])
  }
})
