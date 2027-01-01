// Exercise the built element against a whole-file origin. Both layouts get
// the same artificial per-file wait, with no transfer throttling.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {build} from './build.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-camera-'))
const delay=Number(process.env.PP_DELAY_MS??40)
let browser,server
try{
  await build(root)
  server=createServer((req,res)=>{
    const name=req.url.slice(1)
    if(!name)return res.end('<!doctype html><style>phase-paint{display:block;height:140px}</style><phase-paint portable></phase-paint>')
    const asset=/^fjord-(pages|groups)\/(index|\d+)\.bin$/.test(name)
    if(!asset&&!/^(?:media\/|panorama\/)?[a-z-]+\.mjs$/.test(name))return res.writeHead(404).end()
    const bytes=readFileSync(join(root,name))
    res.setHeader('Cache-Control','no-store')
    if(!asset)res.setHeader('Content-Type','text/javascript')
    if(asset)setTimeout(()=>res.end(bytes),delay)
    else res.end(bytes)
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage({reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',err=>errors.push(String(err)))
  await page.goto('http://127.0.0.1:'+server.address().port+'/')
  await page.evaluate(async()=>{
    await import('./element.mjs')
    const {openStaticRegions}=await import('./panorama/regions.mjs')
    window.openBook=openStaticRegions
    window.card=document.querySelector('phase-paint')
    window.water={viewport:{x:23920,y:18360,width:10240,height:5600},outputWidth:256,outputHeight:140,sample:17n}
    window.town={...water,viewport:{x:44400,y:8880,width:20640,height:8640},sample:333n}
    window.sky={...water,viewport:{x:10,y:15,width:3000,height:500},sample:901n}
    window.rejected=p=>p.then(()=>{throw Error('Expected failure')},e=>e.name)
    window.canvas=()=>card.querySelector('canvas')
    await new Promise(resolve=>new IntersectionObserver(([entry],observer)=>{
      if(entry.isIntersecting){observer.disconnect();resolve()}
    }).observe(card))
  })
  const trials=[]
  for(const layout of ['pages','groups','groups','pages']){
    const report=await page.evaluate(async layout=>{
      let count=0,total=0
      const start=performance.now()
      const book=await openBook(async(name,signal)=>{
        const response=await fetch('./fjord-'+layout+'/'+name,{signal})
        count++
        total+=Number(response.headers.get('content-length'))
        return response
      })
      const sample=await card.selectRegion(book,water)
      if(sample!==17n)throw Error('Wrong initial position')
      const ms=performance.now()-start
      const pixels=canvas().toDataURL()
      if(window.reference&&reference!==pixels)throw Error('Layout mismatch')
      window.reference=pixels
      return {layout,ms:Math.round(ms),count,total}
    },layout)
    assert.ok(report.total>25000)
    trials.push(report)
  }
  assert.ok(trials[1].count<trials[0].count)
  assert.ok(trials[1].total>trials[0].total)
  console.log('Per-file delay',delay,'ms',trials)
  await page.evaluate(async()=>{
    let fail=true,stall=false
    const book=await openBook(async(name,signal)=>{
      if(name!=='index.bin'&&fail){fail=false;return new Response('missing',{status:404})}
      if(stall){
        stall=false
        // Intentionally ignore cancellation until the winning move has drawn.
        return new Promise(resolve=>{
          window.release=async()=>{
            const late=await fetch('./fjord-groups/'+name)
            const data=await late.arrayBuffer()
            if(!signal.aborted)throw Error('Missing cancellation on delayed input')
            resolve(new Response(data))
          }
        })
      }
      return fetch('./fjord-groups/'+name,{signal})
    })
    window.book=book
    const initial=canvas(),saved=card.saveView()
    if(await rejected(card.selectRegion(book,town))!=='RangeError'||canvas()!==initial||
       canvas().toDataURL()!==reference||!card.saveView().every((v,i)=>v===saved[i]))throw Error('Failed move replaced current frame')
    stall=true
    window.pending=rejected(card.selectRegion(book,town))
  })
  await page.waitForFunction(()=>window.release)
  await page.evaluate(async()=>{
    await card.seek(123n)
    if(new DataView(card.saveView().buffer).getBigUint64(12,true)!==123n)throw Error('Old view stopped responding')
    if(await card.selectRegion(book,sky)!==901n||await pending!=='AbortError')throw Error('Stale camera committed')
    window.winner=canvas()
    await release()
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    if(winner!==canvas())throw Error('Late response replaced new frame')
    const controller=new AbortController()
    const cancelled=rejected(card.selectRegion(book,town,{signal:controller.signal}))
    controller.abort()
    if(await cancelled!=='AbortError'||canvas()!==winner)throw Error('Failed cancellation')
    if(await card.selectRegion(book,town)!==333n)throw Error('Retry failed')
  })
  await page.context().setOffline(true)
  await page.evaluate(async()=>{
    if(await card.selectRegion(book,sky)!==901n)throw Error('Offline return failed')
    if(canvas().toDataURL()!==winner.toDataURL())throw Error('Offline pixels changed')
  })
  assert.deepEqual(errors,[])
  console.log('Missing file, pending seek, supersession, cancellation, retry and offline return passed')
}finally{
  server?.close()
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
