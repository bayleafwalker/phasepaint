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
import {buildLayers} from './build.mjs'
import {pattern} from './layer-fixture.mjs'
import {packMedia} from './media/index.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-gallery-')),file=name=>join(root,name)
const repeats=Number(process.env.PP_REPEATS??5)
assert.ok(Number.isInteger(repeats)&&repeats>0&&repeats<=21&&repeats%2)
const count=4
async function run(kind,hold=false){
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  try{
    const page=await browser.newPage({viewport:{width:1000,height:700}})
    page.setDefaultTimeout(10000)
    const errors=[],requested=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('https://gallery.test/**',route=>{
      const name=new URL(route.request().url()).pathname.slice(1)
      if(name===kind+'.pp')requested.push(route.request().url())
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
    if(hold){
      await page.waitForFunction(()=>upgrades>=1)
      await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,100)))
      assert.equal(await page.evaluate(()=>upgrades),1,'Concurrent detail upgrades')
      assert.equal(requested.length,1)
      // A stalled upgrade cannot occupy the lane needed by a new base.
      await page.evaluate(async()=>{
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
    assert.equal(requested.length,rows.length)
    if(hold)assert.deepEqual(requested.map(url=>url.split('?')[1]),['0','1','3'])
    for(const row of rows){
      writeFileSync(file('view.pr'),Buffer.from(row.record))
      const rgba=execFileSync('sdk/native/out/mole',[file(kind+'.pp'),'--request',file('view.pr')])
      assert.deepEqual(row.hash,Array.from(createHash('sha256').update(rgba).digest()))
      assert.ok(Number.isFinite(row.gap)&&row.gap>0)
    }
    return {gap:Math.max(...rows.map(r=>r.gap)),all:await page.evaluate(()=>Math.max(...stamps)-start)}
  }finally{await browser.close()}
}
try{
  buildLayers(root)
  const data=pattern(2),kinds=['raw','gzip']
  writeFileSync(file('base.pp'),await packMedia(pattern(1)))
  for(const kind of kinds){
    writeFileSync(file(kind+'.pp'),await packMedia(kind==='raw'?data:gzipSync(data)))
    writeFileSync(file(kind+'.html'),`<!doctype html><style>
      body{display:grid;grid-template-columns:repeat(2,450px)}canvas{display:block;width:440px}
      </style><script type=module src="./element.mjs"></script>`+
      Array.from({length:count},(_,i)=>`<phase-paint portable stats suspend-after="500" autoplay
        src="base.pp" detail-src="${kind}.pp?${i}"></phase-paint>`).join(''))
  }
  const metrics={raw:[],gzip:[]}
  for(let i=0;i<repeats;i++){
    for(const kind of kinds)metrics[kind].push(await run(kind))
    kinds.reverse()
  }
  for(const [kind,rows] of Object.entries(metrics)){
    const median=k=>rows.map(r=>r[k]).sort((a,b)=>a-b)[repeats>>1].toFixed(1)
    console.log(kind,{repeats,gapMs:median('gap'),allMs:median('all')})
  }
  await run('gzip',true)
  console.log('Concurrent upgrade limit, queued cancellation and native views passed')
}finally{rmSync(root,{recursive:true,force:true})}
