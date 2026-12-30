// Exercise the packaged modules without network access beyond the static fixture.
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {build} from './build.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-rows-'))
let browser
try{
  await build(root)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  const origin='https://parallel.test/'
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin+'/'!==origin)return route.abort()
    return route.fulfill({path:join(root,url.pathname)})
  })
  await page.goto(origin+'bench-parallel.html')
  await page.click('button')
  await page.waitForSelector('#results[data-done]',{timeout:120000})
  const results=JSON.parse(await page.textContent('#results'))
  assert.deepEqual(results.slice(0,3).map(r=>r.workers),[2,3,4])
  assert.deepEqual(results.slice(3).map(r=>r.fixture),['overview','strip'])
  assert.ok(results[4].cuts[3]<288)
  const modes=await page.evaluate(async()=>{
    Object.defineProperty(navigator,'hardwareConcurrency',{value:4,configurable:true})
    const {load}=await import('./host.mjs')
    const scene=await load('fjord.pp',{workers:'auto'})
    const canvas=document.createElement('canvas')
    canvas.width=96
    canvas.height=48
    const actual=await scene.createRenderer({canvas,resize:true})
    const reference=await scene.createRenderer()
    const ctx=canvas.getContext('2d')
    const used=[]
    let time=0,cost=0
    // Exercise both transitions with real workers and a synthetic host timer.
    performance.now=()=>time+=cost
    try{
      for(const width of [0,3441]){
        let failed=false
        try{await actual.draw({outputWidth:width})}catch{failed=true}
        if(!failed||canvas.width!==96)throw Error('Invalid resize changed the destination')
      }
      for(let i=0;i<42;i++){
        cost=i<7?30:i<21?2.5:i<28?12:30
        const w=[96,72,48][i%3],h=w/2
        const r={sample:i===12?2n**64n-1n:BigInt(i*333),
          phases:{boat:[1,2]},outputWidth:w,outputHeight:h,
          viewport:{x:23920+i,y:18360,width:10240,height:5600}}
        const expected=reference.draw(r)
        await actual.draw(r)
        if(canvas.width!==w||canvas.height!==h)throw Error('Incorrect resized canvas')
        const pixels=ctx.getImageData(0,0,w,h).data
        if(!pixels.every((v,k)=>v===expected[k])||actual.nextChange(r)!==reference.nextChange(r))
          throw Error('Adaptive playback disagreed at request '+i)
        used.push(actual.workers)
      }
    }finally{
      delete performance.now
      actual.close()
      reference.close()
      scene.close()
    }
    return used
  })
  assert.deepEqual(modes,[...Array(7).fill(0),...Array(21).fill(2),...Array(14).fill(0)])
  await page.evaluate(async()=>{
    await import('./element.mjs')
    const paint=document.createElement('phase-paint')
    paint.setAttribute('workers','3')
    paint.setAttribute('src','fjord.pp')
    paint.style.cssText='display:block;width:601px'
    const state=window.hostCheck={fallback:0,errors:[],draws:0}
    const put=CanvasRenderingContext2D.prototype.putImageData
    CanvasRenderingContext2D.prototype.putImageData=function(...args){
      state.draws++
      return put.apply(this,args)
    }
    paint.addEventListener('workerfallback',()=>state.fallback++)
    paint.addEventListener('error',e=>state.errors.push(e.detail.message))
    document.body.replaceChildren(paint)
  })
  await page.waitForFunction(()=>window.hostCheck.draws===3)
  await page.click('phase-paint button')
  await page.waitForFunction(()=>window.hostCheck.draws>=9)
  await page.click('phase-paint button')
  await page.waitForTimeout(200)
  const paused=await page.evaluate(()=>window.hostCheck.draws)
  await page.waitForTimeout(150)
  assert.equal(await page.evaluate(()=>window.hostCheck.draws),paused)
  assert.equal(await page.evaluate(()=>window.hostCheck.fallback),0)
  await page.evaluate(()=>{
    // Simulate a host policy preventing module workers.
    window.Worker=class{constructor(){throw Error('Workers unavailable')}}
    document.querySelector('phase-paint').setAttribute('workers','auto')
  })
  await page.waitForFunction(n=>window.hostCheck.fallback===1&&window.hostCheck.draws===n+1,paused)
  assert.deepEqual(await page.evaluate(()=>{
    document.querySelector('phase-paint').remove()
    return window.hostCheck.errors
  }),[])
  assert.deepEqual(errors,[])
  console.log(JSON.stringify(results))
}finally{await browser?.close();rmSync(root,{recursive:true,force:true})}
