// An offline gallery with a real viewport and a controlled restore backlog.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {memory as snapshot} from './browser-memory.mjs'
import {build} from './build.mjs'
import {fixtures} from './portable-check.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-gallery-'))
const path=name=>join(root,name)
let browser
try{
  const measure=process.argv.includes('--memory')
  await build(root)
  fixtures(root)
  const names=['qfp2','lfb','lfd','qfp1','lfb','lfd','lfb','lfd','lfb','lfd']
  writeFileSync(path('gallery.html'),`<!doctype html><style>
    body{margin:0;height:2500px}main{margin-top:${measure?1200:0}px;display:grid;grid-template-columns:repeat(5,180px)}
    phase-paint{display:block;width:170px;height:110px}</style>
    <script type=module src="./element.mjs"></script><main ${process.argv.includes('--budget')?'data-phase-budget="100000000"':''}>`+
    names.map((name,i)=>`<phase-paint src="${name}.pp" view-src="${name}-97.resume" quality="auto" render-width="65"
      updates="${i%2?'full':'auto'}" suspend-after="30" stats></phase-paint>`).join('')+'</main>')
  browser=await chromium.launch({executablePath:process.env.CHROME,args:['--js-flags=--expose-gc']})
  if(!measure&&process.argv.includes('--budget')){
    const tab=await browser.newPage()
    tab.setDefaultTimeout(5000)
    await tab.route('**/*',route=>route.fulfill({path:path(new URL(route.request().url()).pathname.slice(1))}))
    writeFileSync(path('limit.html'),`<!doctype html><script type=module src="./element.mjs"></script>
      <style>phase-paint{display:block;height:100px}</style>
      <main data-phase-budget="1305464">${'<phase-paint suspend-after="30000" src="lfb.pp" view-src="lfb-97.resume" stats></phase-paint>'.repeat(3)}</main>`)
    await tab.addInitScript(()=>{
      window.states=[]
      for(const type of ['error','viewready','residencychange','framesubmit'])
        document.addEventListener(type,e=>states.push([type,e.detail?.state??e.detail?.message]),true)
    })
    await tab.goto('https://gallery.test/limit.html')
    await tab.waitForFunction(()=>document.querySelectorAll('canvas').length===3||states.some(([t])=>t==='error'))
    await tab.waitForFunction(()=>states.some(([t])=>t==='viewready'||t==='error'))
    const extra=[]
    tab.on('request',req=>extra.push(req.url()))
    await tab.context().setOffline(true)
    await tab.evaluate(()=>{
      window.first=document.querySelector('canvas[width="137"]').parentNode
      window.saved=first.saveView()
      window.png=first.querySelector('canvas').toDataURL()
      first.style.transform='translateY(2000px)'
    })
    await tab.waitForFunction(()=>states.filter(([t])=>t==='viewready').length===2)
    assert.ok(await tab.evaluate(()=>first.querySelector('canvas').width===0&&first.saveView().every((v,i)=>v===saved[i])))
    await tab.evaluate(()=>{
      first.style.transform=''
      document.querySelector('canvas[width="137"]').parentNode.remove()
    })
    await tab.waitForFunction(()=>states.filter(([t])=>t==='viewready').length===3)
    await tab.evaluate(()=>document.querySelector('canvas[width="137"]').parentNode.remove())
    await tab.waitForFunction(()=>states.filter(([t])=>t==='framesubmit').length===4)
    assert.ok(await tab.evaluate(()=>first.querySelector('canvas').toDataURL()===png&&!states.some(([t])=>t==='error')))
    await assert.rejects(tab.evaluate(()=>first.setView({...first.inspectView().request,outputWidth:138})),/pixel budget/)
    assert.deepEqual(extra,[])
    assert.equal(await tab.evaluate(()=>document.querySelectorAll('canvas[width="137"]').length),1)
    await tab.context().setOffline(false)
    await tab.evaluate(()=>{
      const root=document.createElement('main')
      root.dataset.phaseBudget='1305463'
      root.append(first.cloneNode(false))
      document.body.append(root)
    })
    await tab.waitForFunction(()=>states.some(([t])=>t==='error'))
    assert.match(await tab.evaluate(()=>states.find(([t])=>t==='error')[1]),/requires 1305464 gallery bytes/)
    // A larger request needs two reservations. Evict neither until
    // both are offscreen, then reclaim both without waiting 30 seconds.
    await tab.evaluate(()=>{
      window.pair=[first.cloneNode(false),first.cloneNode(false)]
      window.group=document.createElement('main')
      group.dataset.phaseBudget=String(2*1305464)
      group.append(...pair)
      document.body.replaceChildren(group)
      states.length=0
    })
    await tab.waitForFunction(()=>states.filter(([t])=>t==='viewready').length===2)
    await tab.evaluate(()=>{
      pair[0].style.transform='translateY(2000px)'
      window.large=first.cloneNode(false)
      large.setAttribute('playback-limits','{"maxPixels":150000}')
      group.append(large)
    })
    await tab.waitForFunction(()=>states.some(([,s])=>s==='queued'))
    await tab.waitForTimeout(100)
    assert.deepEqual(await tab.evaluate(()=>[...group.querySelectorAll('canvas')].map(c=>c.width)),[137,137,0])
    await tab.evaluate(()=>{pair[1].style.transform='translateY(2000px)'})
    await tab.waitForFunction(()=>states.filter(([t])=>t==='viewready').length===3)
    assert.deepEqual(await tab.evaluate(()=>[...group.querySelectorAll('canvas')].map(c=>c.width)),[0,0,137])
    await tab.close()
  }
  const page=await browser.newPage({viewport:{width:960,height:500},reducedMotion:'reduce'})
  page.setDefaultTimeout(6000)
  const errors=[],traffic=[]
  page.on('pageerror',err=>errors.push(String(err)))
  await page.route('**/*',route=>route.fulfill({path:path(new URL(route.request().url()).pathname.slice(1))}))
  await page.addInitScript(()=>{
    window.log=[]
    window.hold=true
    window.loads=[]
    const fetch=window.fetch
    window.fetch=(url,options)=>{
      if(String(url).endsWith('.resume'))loads.push(options.signal)
      return fetch(url,options)
    }
    window.memories=[]
    window.waiters=[]
    window.active=0
    window.peak=0
    const instantiate=WebAssembly.instantiate
    WebAssembly.instantiate=async(...args)=>{
      active++
      peak=Math.max(peak,active)
      try{
        if(window.hold)await new Promise(resolve=>waiters.push(resolve))
        if(window.fault){window.fault=false;throw Error('interrupted restore')}
        const value=await instantiate(...args)
        memories.push(new WeakRef(value.instance.exports.memory))
        return value
      }finally{active--}
    }
    for(const type of ['residencychange','framesubmit','viewready','restoreerror','suspenderror','error'])
      document.addEventListener(type,e=>{
        if(e.target.localName==='phase-paint')log.push({type,state:e.detail?.state,
          index:Array.from(document.querySelectorAll('phase-paint')).indexOf(e.target),at:performance.now()})
      },true)
  })
  await page.goto('https://gallery.test/gallery.html')
  let sample
  if(measure){
    const cdp=await browser.newBrowserCDPSession()
    sample=()=>snapshot(method=>cdp.send(method))
    await page.evaluate(()=>{window.hold=false})
    assert.equal(await page.evaluate(()=>loads.length),0)
    const baseline=await sample()
    const readings=[]
    await page.evaluate(()=>{window.started=performance.now();scrollTo(0,1200)})
    const end=Date.now()+6000
    do{
      readings.push(await sample())
      assert.ok(Date.now()<end,'Gallery startup timed out')
    }while(!await page.evaluate(()=>log.filter(e=>e.type==='viewready').length===10))
    readings.push(await sample())
    console.log({baseline,samples:readings.length,peakPss:Math.max(...readings.map(s=>s.pss)),
      peakRendererPss:Math.max(...readings.map(s=>s.renderers))})
    // Return to the usual gallery coordinates in a single layout pass.
    await page.evaluate(()=>{document.querySelector('main').style.marginTop='0';scrollTo(0,0)})
  }else{
    // Stop real decoders before they allocate. No other card should have
    // requested even its saved camera yet.
    await page.waitForFunction(()=>waiters.length>=2)
    assert.equal(await page.evaluate(()=>loads.length),2)
    await page.evaluate(()=>scrollTo(0,1200))
    await page.waitForFunction(()=>loads.every(signal=>signal.aborted))
    await page.evaluate(()=>{window.hold=false;waiters.splice(0).forEach(done=>done())})
    await page.waitForFunction(()=>active===0)
    assert.deepEqual(await page.evaluate(()=>[loads.length,log.length]),[2,0])
    // Simulate a document visibility interruption without changing layout.
    await page.evaluate(()=>{window.hold=true;scrollTo(0,0)})
    await page.waitForFunction(()=>waiters.length>=2)
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{value:true,configurable:true})
      document.dispatchEvent(new Event('visibilitychange'))
      window.hold=false
      waiters.splice(0).forEach(done=>done())
    })
    await page.waitForFunction(()=>active===0)
    assert.deepEqual(await page.evaluate(()=>[loads.length,loads.every(s=>s.aborted),log.length]),[4,true,0])
    await page.evaluate(()=>{
      window.started=performance.now()
      delete document.hidden
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await page.waitForFunction(()=>log.filter(e=>e.type==='viewready').length===10)
  }
  const cold=await page.evaluate(()=>({peak,requests:loads.filter(signal=>!signal.aborted).length,
    lastMs:log.filter(e=>e.type==='viewready').at(-1).at-started}))
  assert.equal(cold.requests,10)
  assert.ok(cold.peak>=1&&cold.peak<=2)
  if(!measure)assert.equal(cold.peak,2)
  console.log({cold})
  await page.context().setOffline(true)
  page.on('request',req=>traffic.push(req.url()))
  const memory=()=>page.evaluate(async()=>{
    for(let i=0;i<3;i++){await new Promise(resolve=>setTimeout(resolve,10));gc()}
    const bytes=memories.map(ref=>ref.deref()?.buffer.byteLength??0).filter(Boolean)
    return {instances:bytes.length,bytes:bytes.reduce((a,b)=>a+b,0)}
  })
  const before=await memory()
  if(sample)console.log({visible:await sample()})
  assert.equal(before.instances,10)
  await page.evaluate(()=>{
    window.cards=Array.from(document.querySelectorAll('phase-paint'))
    window.saved=cards.map(el=>el.saveView())
    window.inspections=cards.map(el=>el.inspectView())
    scrollTo(0,1200)
  })
  await page.waitForFunction(()=>log.filter(e=>e.state==='suspended').length===10)
  assert.ok(await page.evaluate(()=>inspections.every(({request:q})=>
    q.outputWidth===137&&q.outputHeight===55)),'Saved grid overrides automatic sizing')
  const idle=await memory()
  if(sample)console.log({offscreen:await sample()})
  assert.deepEqual(idle,{instances:0,bytes:0})
  assert.deepEqual(await page.evaluate(()=>cards.map(el=>el.inspectView())),await page.evaluate(()=>inspections))
  await page.evaluate(()=>{
    window.hold=true
    window.peak=0
    scrollTo(0,0)
  })
  await page.waitForFunction(()=>waiters.length>=2)
  await page.waitForTimeout(50)
  assert.equal(await page.evaluate(()=>waiters.length),2)
  await page.evaluate(()=>{
    scrollTo(0,1200)
    window.old=cards[4].seek(111).catch(e=>e.name)
    window.latest=cards[4].seek(617)
  })
  await page.waitForFunction(()=>log.filter(e=>e.state==='cancelled').length>=8)
  assert.equal(await page.evaluate(()=>old),'AbortError')
  await page.evaluate(()=>{window.hold=false;waiters.splice(0).forEach(done=>done())})
  await page.waitForFunction(()=>active===0)
  await page.waitForFunction(()=>log.filter(e=>e.state==='cancelled').length===10)
  assert.deepEqual(await memory(),idle)
  assert.equal(await page.evaluate(()=>log.filter(e=>e.type==='framesubmit').length),10)
  await page.evaluate(()=>{window.began=performance.now();scrollTo(0,0)})
  await page.waitForFunction(()=>log.filter(e=>e.type==='framesubmit').length===20)
  assert.equal(await page.evaluate(()=>latest),617n)
  const result=await page.evaluate(()=>({peak,ready:log.filter(e=>e.type==='viewready').length,
    lastMs:log.filter(e=>e.type==='framesubmit').at(-1).at-began,
    cancelled:log.filter(e=>e.state==='cancelled').length,
    frames:cards.map((el,i)=>{
      const record=el.saveView()
      if(i!==4&&!record.every((v,j)=>v===saved[i][j]))throw Error('Changed saved request')
      const c=el.querySelector('canvas')
      return {record:Array.from(record),rgba:Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)}
    })}))
  assert.equal(result.peak,2)
  assert.equal(result.cancelled,10)
  assert.equal(result.ready,10)
  for(const [i,{record,rgba}] of result.frames.entries()){
    writeFileSync(path('current.pr'),Buffer.from(record))
    const expected=execFileSync('sdk/native/out/mole',[path(names[i]+'.pp'),'--request',path('current.pr')])
    assert.ok(expected.equals(Buffer.from(rgba)),'Native pixels '+i)
  }
  delete result.frames
  const restored=await memory()
  assert.deepEqual(restored,before)
  const pending=new Set()
  let concurrent=0
  for(const {state,index} of await page.evaluate(()=>log)){
    if(state==='restoring')pending.add(index)
    if(state==='cancelled'||state==='resident')pending.delete(index)
    concurrent=Math.max(concurrent,pending.size)
  }
  assert.equal(concurrent,2)
  assert.equal(pending.size,0)
  console.log({before,idle,restored,concurrent,...result})
  const hide=async index=>{
    await page.evaluate(i=>{log.length=0;cards[i].style.transform='translateY(1200px)'},index)
    await page.waitForFunction(()=>log.some(e=>e.state==='suspended'))
  }
  await hide(1)
  await page.evaluate(()=>{window.fault=true;cards[1].style.transform=''})
  await page.waitForFunction(()=>log.some(e=>e.type==='restoreerror'))
  assert.deepEqual(await page.evaluate(()=>cards[1].inspectView()),await page.evaluate(()=>inspections[1]))
  await page.evaluate(()=>cards[1].querySelector('button').click())
  await page.waitForFunction(()=>log.some(e=>e.type==='framesubmit'))
  assert.equal(await page.evaluate(()=>log.some(e=>e.type==='viewready')),false)

  // A held pose can sleep indefinitely. Repaint even if the surface vanished.
  await page.evaluate(async()=>{
    const el=cards[4]
    await el.setPhases(Object.fromEntries(el.inspectView().clocks.map(name=>[name,[0,1]])))
    el.play()
  })
  await page.waitForFunction(()=>cards[4].inspectView().nextVisualChange===null)
  await page.evaluate(()=>{window.heldPixels=cards[4].querySelector('canvas').toDataURL()})
  await hide(4)
  await page.evaluate(()=>{
    log.length=0
    const c=cards[4].querySelector('canvas')
    window.pixels=window.heldPixels
    c.getContext('2d').clearRect(0,0,c.width,c.height)
    if(c.toDataURL()===pixels)throw Error('Surface did not clear')
    cards[4].style.transform=''
  })
  await page.waitForFunction(()=>log.some(e=>e.type==='framesubmit'))
  assert.ok(await page.evaluate(()=>{cards[4].pause();return cards[4].querySelector('canvas').toDataURL()===pixels}))

  if(!process.argv.includes('--budget')){
    // Hold both decoder slots, then queue two partial and three full views.
    await page.evaluate(()=>{
      log.length=0
      window.hold=true
      for(const el of cards.slice(0,7))el.style.transform='translateY(1200px)'
    })
    await page.waitForFunction(()=>log.filter(e=>e.state==='suspended').length===7)
    for(const [i,visible] of [110,110,10,55,12,110,110].entries()){
      await page.evaluate(([i,h])=>{
        const el=cards[i]
        el.style.transform=''
        el.style.transform='translateY('+(h-el.getBoundingClientRect().bottom)+'px)'
      },[i,visible])
      await page.waitForFunction(i=>log.some(e=>e.index===i&&e.state==='queued'),i)
    }
    await page.waitForFunction(()=>waiters.length===2)
    // The fifth card moves fully into view after joining the queue.
    await page.evaluate(()=>new Promise(resolve=>{
      const observer=new IntersectionObserver(entries=>{
        if(entries.at(-1).intersectionRatio===1){
          observer.disconnect()
          requestAnimationFrame(()=>resolve())
        }
      },{threshold:1})
      observer.observe(cards[4])
      cards[4].style.transform=''
    }))
    await page.evaluate(()=>{window.hold=false;waiters.splice(0).forEach(done=>done())})
    await page.waitForFunction(()=>log.filter(e=>e.state==='resident').length===7)
    assert.deepEqual(await page.evaluate(()=>log.filter(e=>e.state==='restoring').map(e=>e.index)),
      [0,1,4,5,2,3,6])
    await page.evaluate(()=>{for(const el of cards)el.style.transform=''})
  }

  await hide(0)
  await page.evaluate(()=>{window.hold=true;cards[0].style.transform=''})
  await page.waitForFunction(()=>waiters.length===1)
  await page.evaluate(()=>{cards[0].remove();window.hold=false;waiters.shift()()})
  await page.waitForFunction(()=>active===0)
  assert.equal((await memory()).instances,9)
  assert.equal(await page.evaluate(()=>cards[0].childElementCount),0)
  assert.equal(await page.evaluate(()=>log.some(e=>e.type!=='residencychange')),false)
  assert.deepEqual(traffic,[])
  assert.deepEqual(errors,[])
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
