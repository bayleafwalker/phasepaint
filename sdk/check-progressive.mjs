import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {chromium} from 'playwright'
import {applyRevision} from './revision.mjs'
import {openMedia,packMedia} from './media/index.mjs'
import {pattern} from './layer-fixture.mjs'
import {build} from './build.mjs'
import {publishLayers} from './progressive.mjs'
import {openEdition} from './request.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-progressive-'))
const src=name=>join(root,'src',name)
let folder='site'
const site=name=>join(root,folder,name)
const origin='https://phasepaint.test/'
let browser
try{
  await build(src(''))
  await assert.rejects(publishLayers(src('base.pp'),src('fjord.pp'),site('')),/layered/)
  const size=await publishLayers(src('base.pp'),src('north-mole.pp'),site(''))
  assert.ok(size.usePatch&&size.patch<size.gzipFull)
  const life=readFileSync(site('life.wasm'))
  const base=await openEdition(readFileSync(site('base.pp')),{life})
  const view={sample:287n,viewport:{x:4,y:3,width:70,height:40},
    outputWidth:105,outputHeight:60,phases:{swell:[3,7]}}
  writeFileSync(site('start.pr'),base.save(view))
  base.close()
  const full=await openEdition(readFileSync(site('detail.pp')),{life})
  // The headless reader can switch files without opening a display.
  const migrate=limit=>execFileSync('sdk/native/out/mole',[site('detail.pp'),'--fit',
    '--from-base',site('base.pp'),site('start.pr'),'--spans',String(limit)],{stdio:'pipe'})
  assert.throws(()=>migrate(258),e=>e.status===2&&!e.stdout.length)
  assert.ok(migrate(259).equals(full.save(view)))
  const independent=(file,limit)=>execFileSync('python3',['-B','sdk/independent/bounds.py',
    file,site('start.pr'),'--fit','--from-base',site('base.pp'),'--spans',String(limit),
    '--source-writes','14615','--wake-edges','130','--wake-spans','704'],{stdio:'pipe'})
  assert.throws(()=>independent(site('detail.pp'),258),e=>e.status===2&&!e.stdout.length)
  assert.ok(independent(site('detail.pp'),259).equals(full.save(view)))
  const html=readFileSync(site('index.html'),'utf8').replace(' portable ', ' portable view-src="./start.pr" ')
  const workerSite=join(root,'worker')
  const parallel=await publishLayers(src('base.pp'),src('north-mole.pp'),workerSite,{worker:true})
  assert.ok(parallel.workerGzip>0&&parallel.usePatch)
  const workerHTML=readFileSync(join(workerSite,'index.html'),'utf8').replace(' portable ', ' portable view-src="./start.pr" ')
  assert.match(workerHTML,/ detail-worker /)
  const patch=readFileSync(site('detail.lfr'))
  const pin=html.match(/detail-pin="([a-f0-9]+)"/)[1]
  const {bytes,clocks}=await openMedia(readFileSync(site('base.pp')))
  // The reader itself can outweigh the saving on a small edition.
  const tiny=Uint32Array.from([0x3142464c,1,1,12,1,1,0,0xff000000,12,1,0,
    0xff0000ff,0,1,16,18,0,1])
  const tinyFile=join(root,'tiny.pp')
  writeFileSync(tinyFile,await packMedia(new Uint8Array(tiny.buffer)))
  const direct=join(root,'direct')
  const noPatch=await publishLayers(tinyFile,tinyFile,direct)
  assert.equal(noPatch.usePatch,false)
  assert.doesNotMatch(readFileSync(join(direct,'index.html'),'utf8'),/detail-patch/)
  const stale=await packMedia(bytes,{title:'Old title',clocks})
  const oldEdition=await openEdition(stale,{life})
  const staleRecord=oldEdition.save(view)
  oldEdition.close()
  const alternate=site('alternate.pp')
  for(const [title,names,hz] of [['Old title',clocks,144],['North Mole',[...clocks].reverse(),144],['North Mole',clocks,72]]){
    const changed=Uint8Array.from(bytes)
    new DataView(changed.buffer).setUint32(12,hz,true)
    writeFileSync(alternate,await packMedia(changed,{title,clocks:names}))
    assert.throws(()=>independent(alternate,259),e=>e.status===2&&!e.stdout.length)
    assert.throws(()=>execFileSync('sdk/native/out/mole',[alternate,'--fit','--from-base',
      site('base.pp'),site('start.pr')],{stdio:'pipe'}),e=>e.status===2&&!e.stdout.length)
  }
  const target=(await openMedia(readFileSync(site('detail.pp')))).bytes
  await assert.rejects(applyRevision(bytes,patch,pin,target.length-1),/Invalid patch fields/)
  await assert.rejects(applyRevision(bytes,patch,pin,Infinity),/Invalid output limit/)
  assert.deepEqual(await applyRevision(bytes,patch,pin,target.length),target)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage({reducedMotion:'reduce'})
  // Routing disables Chromium's HTTP cache. Explicitly model a miss
  // here and exercise real hits in bench-progressive.mjs.
  await page.addInitScript(()=>{
    document.addEventListener('error',e=>{
      if(e.target.localName==='phase-paint')window.rejected=e.detail.message
    },true)
    const get=window.fetch
    window.fetch=(url,init)=>init?.cache==='only-if-cached'?
      Promise.resolve(new Response(null,{status:504})):get(url,init)
  })
  page.setDefaultTimeout(5000)
  const requests=[],errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  let customize=s=>s,mode='blocked',release,worker=false
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    assert.equal(url.origin+'/',origin)
    const name=url.pathname.slice(1)
    requests.push(name)
    if(!name)return route.fulfill({contentType:'text/html',body:customize(worker?workerHTML:html)})
    if(mode==='stale'&&name==='start.pr')return route.fulfill({body:Buffer.from(staleRecord)})
    if(mode==='stale'&&name==='base.pp')return route.fulfill({body:Buffer.from(stale)})
    if(mode==='missingWorker'&&name==='upgrade-worker.mjs')return route.abort()
    if(name==='detail.lfr'){
      if(mode==='blocked')return route.fulfill({body:patch.subarray(0,patch.length-1)})
      if(mode==='corrupt'||mode==='wrongFull'){
        const bad=Buffer.from(patch)
        bad[bad.length-1]^=1
        return route.fulfill({body:bad})
      }
      if(mode==='wait')await new Promise(resolve=>{release=resolve})
    }
    if(name==='detail.pp'&&mode==='wrongFull')return route.fulfill({path:site('base.pp')})
    if(name==='detail.pp'&&mode==='blocked')return route.fulfill({status:503,body:''})
    return route.fulfill({path:site(name)})
  })
  async function start(){
    requests.length=0
    await page.goto(origin)
    await page.waitForSelector('phase-paint canvas')
    await page.evaluate(()=>{
      const el=document.querySelector('phase-paint')
      window.detailErrors=[]
      el.addEventListener('detailerror',event=>detailErrors.push(event.detail.code))
      window.workerErrors=[]
      el.addEventListener('workerfallback',event=>workerErrors.push(event.detail.message))
      window.fallbacks=[]
      el.addEventListener('patchfallback',event=>fallbacks.push(event.detail.message))
    })
    assert.ok(!requests.some(name=>['revision.mjs','detail.pp','detail.lfr'].includes(name)))
  }
  async function snapshot(){
    return page.evaluate(()=>{
      const el=document.querySelector('phase-paint')
      const c=el.querySelector('canvas')
      return {pr:Array.from(el.saveView()),rgba:Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)}
    })
  }
  async function verify(){
    const {pr,rgba}=await snapshot()
    const request=full.restore(Uint8Array.from(pr))
    assert.deepEqual(request.viewport,view.viewport)
    assert.deepEqual(request.phases.swell,[3,7])
    const path=join(root,'export.pr')
    writeFileSync(path,Buffer.from(pr))
    const result=execFileSync('sdk/native/out/mole',[site('detail.pp'),'--request',path],{stdio:['ignore','pipe','pipe']})
    assert.ok(result.equals(Buffer.from(rgba)))
    return request.sample
  }
  const button=text=>page.getByRole('button',{name:text,exact:true})
  await start()
  const old=await snapshot()
  await button('Load detail').click()
  await button('Retry detail').waitFor()
  assert.deepEqual(await snapshot(),old)
  assert.deepEqual(await page.evaluate(()=>fallbacks),['Unexpected patch'])
  mode='wait'
  requests.length=0
  await button('Play').click()
  const pending=page.waitForRequest('**/detail.lfr')
  await button('Retry detail').click()
  await pending
  await page.waitForFunction(()=>new DataView(document.querySelector('phase-paint').saveView().buffer).getBigUint64(12,true)>330n)
  await button('Pause').click()
  const paused=Buffer.from((await snapshot()).pr).readBigUInt64LE(12)
  release()
  await button('Retry detail').waitFor({state:'detached'})
  assert.equal(await verify(),paused)
  assert.deepEqual(requests,['detail.lfr'])
  mode='wrongFull'
  await start()
  await button('Load detail').click()
  await button('Retry detail').waitFor()
  assert.deepEqual(await snapshot(),old)
  mode='corrupt'
  await start()
  await button('Load detail').click()
  await button('Load detail').waitFor({state:'detached'})
  assert.equal(await verify(),287n)
  assert.ok(requests.includes('detail.pp'))
  assert.deepEqual(await page.evaluate(()=>fallbacks),['Unexpected patch'])
  mode='stale'
  await start()
  await button('Load detail').click()
  await button('Load detail').waitFor({state:'detached'})
  assert.equal(await verify(),287n)
  assert.ok(!requests.includes('detail.lfr')&&requests.includes('detail.pp'))
  assert.deepEqual(await page.evaluate(()=>fallbacks),['Unexpected base edition'])
  mode='good'
  await start()
  await button('Load detail').click()
  await button('Load detail').waitFor({state:'detached'})
  assert.equal(await verify(),287n)
  assert.equal(requests.filter(name=>name==='life.wasm').length,1)
  assert.ok(!requests.includes('detail.pp'))
  worker=true
  await start()
  await button('Load detail').click()
  await button('Load detail').waitFor({state:'detached'})
  assert.equal(await verify(),287n)
  assert.ok(requests.includes('upgrade-worker.mjs')&&!requests.includes('detail.pp'))
  assert.deepEqual(await page.evaluate(()=>fallbacks),[])

  mode='missingWorker'
  await start()
  await button('Load detail').click()
  await button('Load detail').waitFor({state:'detached'})
  assert.equal(await verify(),287n)
  assert.ok(requests.includes('detail.pp'))
  assert.equal(await page.evaluate(()=>fallbacks.length),1)

  mode='good'
  await start()
  await page.evaluate(()=>{window.Worker=class{constructor(){throw Error('Worker blocked')}}})
  await button('Load detail').click()
  await button('Load detail').waitFor({state:'detached'})
  assert.deepEqual(await page.evaluate(()=>workerErrors),['Worker blocked'])
  assert.equal(await verify(),287n)
  assert.ok(!requests.includes('detail.pp'))

  // The host can decline detail before fetching it. A missing or
  // understated cost must still hit the decoder's actual ceiling.
  const budget=n=>s=>s.replace(' portable ',` portable playback-limits='{"maxSpans":${n},"maxPixels":6300}' `)
  const spans=full.info.cost.maxSpans
  for(const path of ['advertised','missing','understated','direct']){
    worker=path!=='missing'
    customize=s=>{
      s=budget(spans-1)(s)
      if(path==='advertised')return s
      if(path==='direct')s=s.replace(' detail-patch=', ' unused=')
      return s.replace(/ detail-work='[^']*'/,path==='missing'?'':` detail-work='{"maxSpans":1}'`)
    }
    await start()
    await button('Load detail').click()
    await page.waitForFunction(()=>detailErrors.length||!document.querySelector('phase-paint').textContent.includes('detail'))
    assert.deepEqual(await page.evaluate(()=>detailErrors),['PP_WORK_LIMIT'],path)
    assert.deepEqual(await snapshot(),old)
    assert.deepEqual(await page.evaluate(()=>fallbacks),[])
    assert.equal(requests.includes('detail.pp'),path==='direct')
    assert.equal(requests.includes('detail.lfr'),['missing','understated'].includes(path))
    assert.equal(requests.includes('upgrade-worker.mjs'),path==='understated')
    await page.evaluate(()=>document.querySelector('phase-paint').seek(777n))
    assert.equal(Buffer.from((await snapshot()).pr).readBigUInt64LE(12),777n)
  }
  customize=budget(spans)
  await start()
  await button('Load detail').click()
  await button('Load detail').waitFor({state:'detached'})
  assert.equal(await verify(),287n)
  await assert.rejects(page.evaluate(()=>document.querySelector('phase-paint').setView({outputWidth:106,outputHeight:60})),/budget|limit/i)
  assert.equal(await verify(),287n)
  // Fit an unsaved view once and preserve its output through the swap.
  customize=s=>s.replace('view-src="./start.pr"',`updates="auto" playback-limits='{"maxPixels":1152}'`)
  await start()
  const dimensions=()=>page.evaluate(()=>{
    const {outputWidth,outputHeight}=document.querySelector('phase-paint').inspectView().request
    return [outputWidth,outputHeight]
  })
  assert.deepEqual(await dimensions(),[48,24])
  await button('Load detail').click()
  await button('Load detail').waitFor({state:'detached'})
  assert.deepEqual(await dimensions(),[48,24])
  const fitted=await snapshot()
  const path=join(root,'fitted.pr')
  writeFileSync(path,Buffer.from(fitted.pr))
  assert.ok(execFileSync('sdk/native/out/mole',[site('detail.pp'),'--request',path]).equals(Buffer.from(fitted.rgba)))
  // A saved camera is an exact request. Never silently shrink it.
  for(const policy of ['{"maxPixels":6299}','{"maxSpans":255}','{"maxSpan":258}','{"maxPixels":-1}']){
    customize=s=>s.replace(' portable ',` portable playback-limits='${policy}' `)
    await page.goto(origin)
    await page.waitForFunction(()=>window.rejected)
    assert.equal(await page.locator('phase-paint canvas').count(),0)
  }
  customize=s=>s

  // Removing the element must terminate a live worker, abort the pending
  // patch request and never trigger a fallback download.
  mode='wait'
  await start()
  const started=page.waitForEvent('worker')
  const download=page.waitForRequest('**/detail.lfr')
  await button('Load detail').click()
  const running=await started
  await download
  const stopped=running.waitForEvent('close',{timeout:3000})
  const failed=page.waitForEvent('requestfailed',{predicate:r=>r.url().endsWith('detail.lfr')})
  await page.evaluate(()=>document.querySelector('phase-paint').remove())
  await stopped
  await failed
  release()
  assert.ok(!requests.includes('detail.pp'))
  assert.deepEqual(await page.evaluate(()=>fallbacks),[])
  assert.deepEqual(errors,[])
  // Once reconstruction finishes, removal during section validation
  // must stop at that checkpoint without instantiating the new decoder.
  writeFileSync(src('large.base'),pattern(1))
  writeFileSync(src('large.detail'),pattern(2))
  folder='large'
  const large=await publishLayers(src('large.base'),src('large.detail'),site(''))
  assert.ok(large.usePatch)
  mode='good'
  customize=()=>readFileSync(site('index.html'),'utf8')
  await start()
  await page.evaluate(()=>{
    window.steps=window.instantiations=0
    const instantiate=WebAssembly.instantiate
    WebAssembly.instantiate=(...args)=>{instantiations++;return instantiate(...args)}
    scheduler.yield=async()=>{
      steps++
      document.querySelector('phase-paint')?.remove()
    }
  })
  await button('Load detail').click()
  await page.waitForFunction(()=>window.steps>0)
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  assert.deepEqual(await page.evaluate(()=>[steps,instantiations,fallbacks]),[1,0,[]])
  assert.ok(!requests.includes('detail.pp'))
  assert.deepEqual(errors,[])
  full.close()
  console.log(size)
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
