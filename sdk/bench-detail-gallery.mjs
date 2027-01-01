// Four live views requesting independent editions at once. All timings
// measure host calls in headless Chromium, including scheduling delays.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {chromium} from 'playwright'
import {instrumentWorker,observeWorker} from './gallery-worker-timing.mjs'
import {peakReader} from './peak-reader.mjs'
import {checkRestore} from './gallery-restore.mjs'
import {instrument,counters} from './gallery-stages.mjs'
import {buildLayers} from './build.mjs'
import {pattern} from './layer-fixture.mjs'
import {packMedia} from './media/index.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-gallery-')),file=name=>join(root,name)
const repeats=Number(process.env.PP_REPEATS??5)
assert.ok(Number.isInteger(repeats)&&repeats>0&&repeats<=21&&repeats%2)
const workerTiming=process.env.PP_WORKER_TIMINGS==='1'
const count=4,profile=!workerTiming&&process.env.PP_STAGES==='1'
async function run(kind,stall){
  const hold=stall==='decoder'||stall==='cancelReady'
  let unblock
  const gate=new Promise(resolve=>{unblock=resolve})
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  try{
    const page=await browser.newPage({viewport:{width:1000,height:700}})
    page.setDefaultTimeout(10000)
    if(workerTiming)await page.addInitScript(observeWorker)
    const errors=[],requested=[],workers=[]
    page.on('worker',worker=>workers.push(worker.url()))
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('https://gallery.test/**',async route=>{
      const name=new URL(route.request().url()).pathname.slice(1)
      if(name===kind+'.pp')requested.push(route.request().url())
      if(stall==='cancelReady'&&route.request().url().endsWith('.pp?1'))await gate
      if(stall==='fetch'&&route.request().url().endsWith('.pp?0'))await gate
      if(hold&&name==='element.mjs'){
        const source=readFileSync(file(name),'utf8'),anchor='release=await decoderSlot(signal,true)'
        assert.equal(source.split(anchor).length,2)
        return route.fulfill({contentType:'text/javascript',
          body:source.replace(anchor,"performance.mark('waiting');"+anchor)})
      }
      if(workerTiming&&name==='inflate-worker.mjs')return route.fulfill({contentType:'text/javascript',
        body:instrumentWorker(readFileSync(file(name),'utf8'))})
      if(profile&&name.endsWith('.mjs'))return route.fulfill({contentType:'text/javascript',
        body:instrument(name,readFileSync(file(name),'utf8'))})
      return route.fulfill({path:file(name)})
    })
    await page.addInitScript(()=>{
      const draw=CanvasRenderingContext2D.prototype.putImageData
      window.writes=new Map()
      CanvasRenderingContext2D.prototype.putImageData=function(...args){
        if(!writes.has(this.canvas))writes.set(this.canvas,[])
        writes.get(this.canvas).push(performance.now())
        return draw.apply(this,args)
      }
    })
    await page.goto('https://gallery.test/'+kind+'.html')
    await page.waitForFunction(count=>writes.size===count&&[...writes.values()].every(row=>row.length>5),count)
    const peak=await peakReader(page,await browser.newBrowserCDPSession())
    const before=peak()
    if(profile)await page.evaluate(values=>{window.gallery=values},counters())
    await page.evaluate(hold=>{
      const nodes=Array.from(document.querySelectorAll('phase-paint'))
      window.stamps=nodes.map(()=>0)
      window.upgrades=0
      if(hold){
        const gate=new Promise(resolve=>{window.release=resolve})
        const instantiate=WebAssembly.instantiate
        WebAssembly.instantiate=async(...args)=>{
          if(++upgrades===1)await gate
          return instantiate(...args)
        }
      }
      window.start=performance.now()
      nodes.forEach((el,i)=>{
        el.addEventListener('viewready',()=>{stamps[i]=performance.now()},{once:true})
        el.addEventListener('detailerror',e=>{throw e.detail})
        el.querySelectorAll('button')[1].click()
      })
    },hold)
    if(stall==='fetch'){
      await page.waitForFunction(()=>stamps.slice(1).every(Boolean))
      assert.equal(await page.evaluate(()=>stamps[0]),0)
      unblock()
    }
    if(hold){
      await page.waitForFunction(()=>upgrades>=1)
      unblock()
      await page.waitForFunction(()=>performance.getEntriesByName('waiting').length===2)
      assert.equal(await page.evaluate(()=>upgrades),1,'Concurrent detail upgrades')
      assert.equal(requested.length,2)
      if(stall==='cancelReady'){
        // Discard a completed download while the decoder is still occupied.
        const third=page.waitForRequest(req=>req.url().endsWith('gzip.pp?2'))
        await page.evaluate(()=>document.querySelectorAll('phase-paint')[1].remove())
        await third
        await page.evaluate(()=>release())
      }else await page.evaluate(async()=>{
        const extra=document.querySelector('phase-paint').cloneNode(false)
        extra.removeAttribute('detail-src')
        const ready=new Promise(resolve=>extra.addEventListener('viewready',resolve,{once:true}))
        document.querySelectorAll('phase-paint')[2].replaceWith(extra)
        await ready
        extra.remove()
        release()
      })
    }
    await page.waitForFunction(n=>stamps.filter(Boolean).length===n,hold?count-1:count)
    const high=peak()
    assert.equal(workers.length,kind==='worker'?count:kind==='reuse'?1:0,'Unexpected gzip worker count')
    const rows=await page.evaluate(async()=>{
      const end=performance.now()
      const nodes=Array.from(document.querySelectorAll('phase-paint'))
      for(const el of nodes)el.querySelector('button').click()
      return Promise.all(nodes.map(async el=>{
        const c=el.querySelector('canvas'),times=writes.get(c)
        const first=times.findIndex(t=>t>=start)
        const gaps=times.slice(first).map((t,i)=>t-times[first+i-1])
        const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data
        const record=Array.from(el.saveView())
        const hash=await crypto.subtle.digest('SHA-256',pixels)
        return {record,hash:Array.from(new Uint8Array(hash)),gap:Math.max(...gaps,end-times.at(-1))}
      }))
    })
    assert.deepEqual(errors,[])
    assert.equal(requested.length,rows.length+Number(stall==='cancelReady'))
    if(stall==='decoder')assert.deepEqual(requested.map(url=>url.split('?')[1]).sort(),['0','1','3'])
    if(stall==='cancelReady')assert.equal(await page.evaluate(()=>upgrades),3)
    for(const row of rows){
      writeFileSync(file('view.pr'),Buffer.from(row.record))
      const rgba=execFileSync('sdk/native/out/mole',[file(kind+'.pp'),'--request',file('view.pr')])
      assert.deepEqual(row.hash,Array.from(createHash('sha256').update(rgba).digest()))
      assert.ok(Number.isFinite(row.gap)&&row.gap>0)
    }
    const timings=profile?await page.evaluate(()=>window.gallery):{}
    if(profile){
      for(const [key,ms] of Object.entries(timings)){
        if(kind==='raw'&&['read','checksum','copy'].includes(key))assert.equal(ms,0)
        else assert.ok(ms>0,'Missing timing '+key)
      }
    }
    if(workerTiming){
      const stats=await page.evaluate(()=>window.workerTimes)
      assert.equal(stats.jobs,count)
      assert.equal(stats.blocks,count*17)
      assert.ok(stats.launch>0&&stats.trips>0)
      Object.assign(timings,stats)
    }
    return {...timings,peakKiB:high,growthKiB:high-before,gap:Math.max(...rows.map(r=>r.gap)),all:await page.evaluate(()=>Math.max(...stamps)-start)}
  }finally{unblock();await browser.close()}
}
try{
  buildLayers(root)
  const data=pattern(2),kinds=workerTiming?['worker','reuse']:profile?['raw','gzip']:['raw','gzip','worker','reuse']
  writeFileSync(file('base.pp'),await packMedia(pattern(1)))
  for(const kind of kinds){
    writeFileSync(file(kind+'.pp'),await packMedia(kind==='raw'?data:gzipSync(data)))
    writeFileSync(file(kind+'.html'),`<!doctype html><style>
      body{display:grid;grid-template-columns:repeat(2,450px)}canvas{display:block;width:440px}
      </style><script type=module src="./element.mjs"></script>`+
      Array.from({length:count},(_,i)=>`<phase-paint portable stats suspend-after="500" autoplay
        src="base.pp" ${kind==='worker'?'detail-worker':kind==='reuse'?'detail-worker="reuse"':''} detail-src="${kind}.pp?${i}"></phase-paint>`).join(''))
  }
  const metrics=Object.fromEntries(kinds.map(kind=>[kind,[]]))
  for(let i=0;i<repeats;i++){
    for(const kind of kinds)metrics[kind].push(await run(kind))
    kinds.push(kinds.shift())
  }
  for(const [kind,rows] of Object.entries(metrics)){
    const median=k=>rows.map(r=>r[k]).sort((a,b)=>a-b)[repeats>>1].toFixed(1)
    const stages=profile?Object.fromEntries(Object.keys(counters()).map(k=>[k,median(k)])):{}
    if(workerTiming)Object.assign(stages,{launchMs:median('launch'),tripsMs:median('trips')})
    console.log(kind,{repeats,gapMs:median('gap'),allMs:median('all'),peakKiB:median('peakKiB'),growthKiB:median('growthKiB'),...stages})
  }
  if(!workerTiming){
    await run('raw','fetch')
    await run('gzip','decoder')
    await run('gzip','cancelReady')
    await checkRestore(file)
    console.log('Concurrent upgrade limit, queued cancellation and native views passed')
  }
}finally{rmSync(root,{recursive:true,force:true})}
