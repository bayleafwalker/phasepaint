// Verify the disposable worker and the final bitmap handoff against native.
import {chromium} from 'playwright'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'

const dir=resolve(process.argv[2])
const origin='https://gallery.test'
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin)return route.abort()
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html>'})
    return route.fulfill({path:join(dir,'site',url.pathname.slice(1))})
  })
  await page.goto(origin)
  const samples=[617,617,3599,0]
  const results=await page.evaluate(async samples=>{
    const {openGallery}=await import('/gallery.mjs')
    const {get}=await import('/host.mjs')
    const {memoryPlan,memoryPool}=await import('/edition.mjs')
    const wire=await get('edition.pt')
    const cost=memoryPlan(wire,'gallery'),pool=memoryPool(cost.peak)
    function start(signal){
      const canvas=document.createElement('canvas')
      canvas.width=3840;canvas.height=2160
      if(cost.ground)canvas.setAttribute('data-ground','')
      document.body.append(canvas)
      return {canvas,opened:openGallery(wire,{canvas,pool,signal})}
    }
    const test=async promise=>promise.then(()=>null,e=>e.message)
    const stop=new AbortController()
    const cancelled=start(stop.signal).opened
    stop.abort()
    const abort=await cancelled.catch(e=>e.name)
    const {canvas,opened}=start()
    const denied=await test(start().opened)
    const view=await opened
    const invalid=await test(view.draw(-1))
    const ctx=new OffscreenCanvas(3840,2160).getContext('2d',{willReadFrequently:true})
    const frames=[]
    for(const n of samples){
      await view.draw(n)
      ctx.drawImage(canvas,0,0)
      const pixels=ctx.getImageData(0,0,3840,2160).data
      frames.push(new Uint8Array(await crypto.subtle.digest('SHA-256',pixels)).toHex())
    }
    const drawing=view.draw(600)
    const overlap=test(view.draw(5))
    view.close()
    view.close()
    const interrupted=await drawing.catch(e=>e.name)
    return {frames,abort,denied,invalid,overlap:await overlap,interrupted,stats:pool.stats,width:canvas.width}
  },samples)
  assert.equal(results.abort,'AbortError')
  assert.match(results.denied,/budget/)
  assert.match(results.invalid,/Invalid sample/)
  assert.match(results.overlap,/pending/)
  assert.equal(results.interrupted,'AbortError')
  assert.equal(results.stats.used,0)
  assert.equal(results.width,0)
  for(const [i,n] of samples.entries()){
    const raw=spawnSync(process.env.TILE_RENDER||'sdk/tiles/render',[dir,String(n),'1'],{maxBuffer:34000000})
    assert.equal(raw.status,0,raw.stderr?.toString())
    assert.equal(results.frames[i],createHash('sha256').update(raw.stdout).digest('hex'))
  }
  assert.deepEqual(errors,[])
  console.log('Gallery: interruption, budget and four full UHD native bitmap matches passed')
}finally{await browser.close()}
