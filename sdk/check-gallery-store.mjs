// Only the disposable Playwright profile is interrupted. After the first
// launch the test origin serves the shared SDK but refuses all media.
import {chromium} from 'playwright'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {build} from './build.mjs'
import {fixtures} from './portable-check.mjs'
import {openEdition} from './request.mjs'
import {compileTake} from './take.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-gallery-store-'))
const path=name=>join(root,name)
const keys=['lfb','qfp2','pn']
const origin='https://wall.test/'
const errors=[]
async function start(initial){
  const context=await chromium.launchPersistentContext(path('profile'),{
    executablePath:process.env.CHROME,headless:true,offline:true
  })
  const page=context.pages()[0]
  page.on('pageerror',e=>errors.push(String(e)))
  await context.route('**/*',route=>{
    const url=route.request().url(),name=url.slice(origin.length)
    if(!url.startsWith(origin)||(!initial&&/\.(pp|tk)$/.test(name))){
      errors.push(url)
      return route.abort()
    }
    return name?route.fulfill({path:path(name)}):route.fulfill({contentType:'text/html',body:'<!doctype html><body>'})
  })
  await page.goto(origin)
  await page.evaluate(async()=>{
    window.store=await import('./gallery-store.mjs')
    window.api=await import('./recording-gallery.mjs')
    window.expectFailure=async(p,re)=>{
      try{await p}catch(e){if(re.test(e.message))return;throw e}
      throw Error('Expected failure '+re)
    }
    window.attach=async saved=>{
      const entries=saved.entries.map(e=>({...e,canvas:document.createElement('canvas'),options:{thread:'main'}}))
      return api.recordingGallery(entries,{position:saved.position})
    }
  })
  return {context,page}
}
async function crash({context,page}){
  const session=await context.newCDPSession(page)
  const closed=context.waitForEvent('close',{timeout:30000})
  void session.send('Browser.crash').catch(()=>{})
  await closed
  console.log("Disposable browser context closed during transaction")
}
let current
try{
  await build(root)
  fixtures(root)
  for(const key of keys){
    const source=readFileSync(path(key+'.pp'))
    const scene=await openEdition(source,{life:readFileSync(path('life.wasm')),indexed:readFileSync(path('pack.wasm'))})
    const request={outputWidth:64,outputHeight:32}
    const take=compileTake(scene,[{us:0,request},{us:50000,request:{...request,sample:288n,outputWidth:57}},
      {us:3000000,request:{...request,sample:0n}}])
    scene.close()
    writeFileSync(path(key+'.tk'),take)
  }
  current=await start(true)
  const saved=await current.page.evaluate(async keys=>{
    const read=async n=>new Uint8Array(await (await fetch(n)).arrayBuffer())
    const entries=await Promise.all(keys.map(async key=>({key,source:await read(key+'.pp'),take:await read(key+'.tk')})))
    if(await store.readGallery('wall')!==null)throw Error('Dirty profile')
    const dense=entries[1]
    const group=Array.from({length:5},(_,i)=>({...dense,key:'view'+i,timeUs:i*50000}))
    const stored=await store.installGallery('shared',group)
    if(stored.bytes!==5*(dense.source.length+dense.take.length)||
      stored.storedBytes!==dense.source.length+5*dense.take.length)throw Error('Incorrect sharing budget')
    const wrong=group.map(e=>({...e}))
    wrong[4].take=entries[0].take
    await expectFailure(store.installGallery('shared',wrong,{revision:stored.revision}),/take|request|edition/i)
    await expectFailure(store.readGallery('shared',{blobs:true,maxBytes:stored.bytes-1}),/budget/)
    const shared=await store.readGallery('shared',{blobs:true})
    if(shared.revision!==stored.revision||new Set(shared.entries.map(e=>e.source)).size!==1)
      throw Error('Shared storage mismatch')
    const host=await api.recordingGallery(shared.entries.map(e=>({...e,canvas:document.createElement('canvas'),
      options:{thread:'main'}})),{position:shared.position,blobs:true})
    for(let i=0;i<5;i++){
      const state=await host.snapshot('view'+i,{pixels:true})
      if(state.timeUs!==BigInt(50000*i)||state.pixels.length!==(i?57:64)*32*4)
        throw Error('Shared source changed independent position')
    }
    await host.close()
    await store.removeGallery('shared',stored.revision)
    await expectFailure(store.installGallery('wall',entries,{maxBytes:1}),/budget/)
    const {revision,bytes}=await store.installGallery('wall',entries)
    const opened=await store.readGallery('wall')
    await expectFailure(store.readGallery('wall',{maxBytes:bytes-1}),/budget/)
    const gallery=window.live=await attach(opened)
    await gallery.play()
    await new Promise(done=>setTimeout(done,130))
    const position=gallery.checkpoint()
    const attempts=await Promise.allSettled([0,1].map(()=>store.commitGallery('wall',revision,position)))
    if(attempts.filter(x=>x.reason?.code==='PP_STALE_GALLERY').length!==1)throw Error('Lost update')
    const next=attempts.find(x=>x.status==='fulfilled').value
    await expectFailure(store.removeGallery('wall',revision),/revision/)
    const revised=await api.saveGalleryMark(entries.slice(1))
    await expectFailure(store.commitGallery('wall',next,revised),/changed/)
    const bad=structuredClone(entries)
    bad.at(-1).take[9]^=1
    await expectFailure(store.installGallery('wall',bad,{revision:next}),/take/i)
    if((await store.readGallery('wall')).revision!==next)throw Error('Failed admission replaced slot')
    return {revision:next,position:[...position],bytes,stored}
  },keys)
  // Hold a real write transaction open with an acknowledged but uncommitted
  // deletion. Kill Chromium before any shutdown code can flush newer state.
  await current.page.evaluate(()=>new Promise((resolve,reject)=>{
    const req=indexedDB.open('phasepaint-recordings-v1')
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>{
      const tx=req.result.transaction(['positions','media'],'readwrite')
      const table=tx.objectStore('positions')
      table.delete('wall')
      tx.objectStore('media').delete('wall').onsuccess=()=>{
        const keep=()=>{table.count().onsuccess=keep}
        keep()
        resolve()
      }
    }
  }))
  await crash(current)
  current=await start(false)
  const replay=await current.page.evaluate(async()=>{
    const opened=await store.readGallery('wall')
    const gallery=await attach(opened)
    const shots=[]
    for(const {key} of opened.entries){
      const {timeUs,pixels,events}=await gallery.snapshot(key,{pixels:true})
      shots.push({key,us:String(timeUs),pixels:[...pixels],events})
    }
    await gallery.close()
    return {revision:opened.revision,position:[...opened.position],shots}
  })
  assert.equal(replay.revision,saved.revision)
  assert.deepEqual(replay.position,saved.position)
  assert.equal(replay.shots.length,keys.length)
  writeFileSync(path('wall.tg'),Buffer.from(replay.position))
  for(const {key,us,pixels,events} of replay.shots){
    assert.ok(BigInt(us)>=50000n)
    const result=spawnSync(process.env.PLAYER??'sdk/native/out/mole',
      [path(key+'.pp'),'--resume-gallery',path(key+'.tk'),path('wall.tg'),key])
    assert.equal(result.status,0,result.stderr.toString())
    assert.ok(result.stdout.equals(Buffer.from(pixels)))
    assert.deepEqual(result.stderr.toString().split('\n').filter(Boolean),events)
  }
  await current.page.evaluate(async()=>{
    const before=await store.readGallery('wall')
    const next=api.advanceGalleryMark(before.position,3000000)
    await store.commitGallery('wall',before.revision,next)
    await new Promise((resolve,reject)=>{
      const req=indexedDB.open('phasepaint-recordings-v1')
      req.onsuccess=()=>{
        const tx=req.result.transaction('positions','readwrite')
        const table=tx.objectStore('positions')
        const read=table.get('wall')
        read.onsuccess=()=>{
          const row=read.result
          row.current[40]^=1
          table.put(row,'wall')
        }
        tx.oncomplete=()=>{req.result.close();resolve()}
        tx.onabort=()=>reject(tx.error)
      }
    })
    const recovered=await store.readGallery('wall')
    if(!recovered.recovered||!recovered.position.every((x,i)=>x===before.position[i]))
      throw Error('Backup not recovered')
    const revision=await store.commitGallery('wall',recovered.revision,next)
    const verified=await store.readGallery('wall')
    if(verified.recovered||!verified.position.every((x,i)=>x===next[i]))throw Error('Repair failed')
    const writer=store.galleryWriter('wall',revision)
    let offset=0
    const stream={checkpoint:()=>api.advanceGalleryMark(next,offset)}
    if(await writer.save(stream)!==revision)throw Error('Idle checkpoint changed revision')
    const writes=[]
    for(offset=1;offset<=240;offset++)writes.push(writer.save(stream))
    const revisions=new Set(await Promise.all(writes))
    if(revisions.size!==2)throw Error('Expected only first and last writes')
    const final=await store.readGallery('wall')
    const expected=api.advanceGalleryMark(next,240)
    if(!final.position.every((x,i)=>x===expected[i]))throw Error('Missed final position')
    const stale=store.galleryWriter('wall',revision)
    const collision=await Promise.allSettled([stale.save(stream),stale.save(stream)])
    if(collision.some(x=>x.reason?.code!=='PP_STALE_GALLERY'))throw Error('Old writer replaced progress')
    const controller=new AbortController()
    const aborting=store.galleryWriter('wall',writer.revision,{signal:controller.signal})
    const update=aborting.save(stream)
    controller.abort()
    await expectFailure(update,/abort/i)
    // Inject a quota error during a metadata write. The writer must
    // retain its revision, reject the pending slot and permit retry.
    const put=IDBObjectStore.prototype.put
    try{
      IDBObjectStore.prototype.put=function(){throw new DOMException('quota','QuotaExceededError')}
      const failure=await Promise.allSettled([writer.save(stream),writer.save(stream)])
      if(failure.some(x=>x.reason?.name!=='QuotaExceededError'))throw Error('Missing quota failure')
    }finally{IDBObjectStore.prototype.put=put}
    if((await store.readGallery('wall')).revision!==final.revision)throw Error('Lost checkpoint')
    if(await writer.save(stream)===final.revision)throw Error('Retry missing')
    await store.removeGallery('wall',writer.revision)
    if(await store.readGallery('wall')!==null)throw Error('Removal failed')
  })
  assert.deepEqual(errors,[])
  console.log({sharedBytes:saved.stored.storedBytes,expandedBytes:saved.stored.bytes,mediaBytes:saved.bytes,positionBytes:saved.position.length,matched:replay.shots.length,mediaRefetches:0})
}finally{
  await current?.context.close().catch(()=>{})
  rmSync(root,{recursive:true,force:true})
}
