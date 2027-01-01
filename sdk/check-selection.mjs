// Exercise a mounted element, including rollback at the first canvas write.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {build} from './build.mjs'
import {fixtures} from './portable-check.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-select-'))
const path=name=>join(root,name)
let browser
try{
  await build(root)
  fixtures(root)
  const wire=statSync(path('lfb.pp')).size
  writeFileSync(path('index.html'),`<!doctype html><script type=module src="./element.mjs"></script>
    <style>phase-paint{display:block;height:100px}</style>
    <main data-phase-budget="100000000" data-phase-sources="16000000">
      <phase-paint suspend-after="10" src="lfb.pp" view-src="lfb-97.resume" updates="auto" stats></phase-paint>
    </main>
    <section data-phase-budget="1500000"></section><section data-phase-sources="${wire}"></section>`)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage()
  page.setDefaultTimeout(5000)
  const errors=[],traffic=[]
  page.on('pageerror',e=>errors.push(String(e)))
  await page.route('**/*',route=>route.fulfill({path:path(new URL(route.request().url()).pathname.slice(1))}))
  await page.addInitScript(()=>{
    window.ready=0
    document.addEventListener('viewready',()=>ready++,true)
    document.addEventListener('error',e=>{throw Error(e.detail?.message??'unexpected error')},true)
  })
  await page.goto('https://select.test/index.html')
  await page.waitForFunction(()=>ready===1)
  await page.evaluate(async()=>{
    window.el=document.querySelector('phase-paint')
    window.canvas=()=>el.querySelector('canvas')
    window.before=canvas()
    window.saved=el.saveView()
    window.png=before.toDataURL()
    window.intact=()=>canvas()===before&&before.toDataURL()===png&&el.saveView().every((v,i)=>v===saved[i])
    window.rejection=p=>p.then(()=>{throw Error('Unexpected successful selection')},e=>e.code==='PP_WORK_LIMIT'?e.code:e.name)
    for(const section of document.querySelectorAll('section'))section.append(el.cloneNode(false))
  })
  await page.waitForFunction(()=>ready===3)
  assert.equal(await page.evaluate(()=>typeof el.selectScene),'function')
  assert.deepEqual(await page.evaluate(()=>Promise.all(Array.from(document.querySelectorAll('section phase-paint'),
    card=>rejection(card.selectScene('lfb.pp',{view:'lfb-97.resume'}))))),['PP_WORK_LIMIT','PP_WORK_LIMIT'])
  assert.ok(await page.evaluate(async()=>{
    await rejection(el.selectScene(new Uint8Array(8)))
    await rejection(el.selectScene('lfd.pp',{view:saved}))
    const proto=CanvasRenderingContext2D.prototype,put=proto.putImageData
    proto.putImageData=function(){throw Error('forced first draw failure')}
    try{await rejection(el.selectScene('lfd.pp',{view:'lfd-97.resume'}))}
    finally{proto.putImageData=put}
    return intact()&&ready===3
  }))
  await page.evaluate(()=>{
    const fetch=window.fetch
    window.fetch=(url,options)=>url==='held.pp'?new Promise(resolve=>window.release=()=>resolve(fetch('lfd.pp'))):fetch(url,options)
    window.stale=rejection(el.selectScene('held.pp'))
  })
  await page.waitForFunction(()=>window.release)
  await page.evaluate(async()=>{
    await el.seek(617)
    await el.selectScene('qfp2.pp',{view:'qfp2-97.resume'})
    release()
  })
  assert.equal(await page.evaluate(()=>stale),'AbortError')
  const verify=async name=>{
    const {view,rgba}=await page.evaluate(()=>{
      const c=canvas()
      return {view:Array.from(el.saveView()),rgba:Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)}
    })
    writeFileSync(path('actual.pr'),Buffer.from(view))
    assert.ok(readFileSync(path(name+'-97.resume')).equals(Buffer.from(view)))
    assert.ok(execFileSync('sdk/native/out/mole',[path(name+'.pp'),'--request',path('actual.pr')]).equals(Buffer.from(rgba)))
  }
  await verify('qfp2')
  await page.evaluate(()=>{
    window.controller=new AbortController()
    window.release=null
    el.play()
    window.cancelled=rejection(el.selectScene('held.pp',{signal:controller.signal}))
  })
  await page.waitForFunction(()=>window.release)
  await page.waitForFunction(()=>el.inspectView().request.sample>287n)
  assert.equal(await page.evaluate(async()=>{
    controller.abort()
    release()
    return await cancelled
  }),'AbortError')
  assert.ok(await page.evaluate(()=>el.inspectView().playing&&el.inspectView().format==='QFP2'))
  await page.evaluate(async()=>{
    el.pause()
    await el.seek(287)
    window.release=null
    window.hiddenAttempt=rejection(el.selectScene('held.pp'))
  })
  await page.waitForFunction(()=>window.release)
  await page.evaluate(()=>{el.style.transform='translateY(2000px)'})
  assert.equal(await page.evaluate(()=>hiddenAttempt),'AbortError')
  await page.evaluate(()=>{release();el.style.transform=''})
  await page.waitForFunction(()=>canvas().width===137)
  await verify('qfp2')
  // A separate portable element can switch through PN01 outside CPU-only
  // gallery accounting. Warm the fixed renderer modules before disconnect.
  await page.evaluate(()=>{
    window.extra=document.createElement('phase-paint')
    extra.setAttribute('portable','')
    extra.setAttribute('src','lfb.pp')
    document.querySelectorAll('section').forEach(section=>section.remove())
    document.body.append(extra)
  })
  await page.waitForFunction(()=>ready===5)
  await page.evaluate(async()=>{
    extra.play()
    const sample=await extra.selectScene('pn.pp',{view:'pn-97.resume'})
    if(sample!==287n||!extra.inspectView().playing)throw Error('Lost playback intent')
    extra.pause()
    await extra.selectScene('lfb.pp')
  })
  await page.context().setOffline(true)
  page.on('request',req=>traffic.push(req.url()))
  for(const name of ['lfd','lfb','qfp1','qfp2']){
    await page.evaluate(async([bytes,record])=>{
      const data=new Uint8Array(bytes),view=new Uint8Array(record)
      const pending=el.selectScene(data,{view})
      data.fill(0);view.fill(0)
      await pending
    },[Array.from(readFileSync(path(name+'.pp'))),Array.from(readFileSync(path(name+'-97.resume')))])
    await verify(name)
  }
  await page.evaluate(async([bytes,record])=>{
    window.el=extra
    await el.selectScene(new Uint8Array(bytes),{view:new Uint8Array(record)})
  },[Array.from(readFileSync(path('pn.pp'))),Array.from(readFileSync(path('pn-97.resume')))])
  await verify('pn')
  assert.equal(await page.evaluate(()=>ready),12)
  assert.deepEqual(traffic,[])
  assert.deepEqual(errors,[])
  console.log('Offline scene switching, native pixels, stale work, decoder and first-frame failure, and gallery budgets passed')
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
