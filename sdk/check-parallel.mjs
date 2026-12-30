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
    document.querySelector('phase-paint').setAttribute('workers','4')
  })
  await page.waitForFunction(n=>window.hostCheck.fallback===1&&window.hostCheck.draws===n+1,paused)
  assert.deepEqual(await page.evaluate(()=>{
    document.querySelector('phase-paint').remove()
    return window.hostCheck.errors
  }),[])
  assert.deepEqual(errors,[])
  console.log(JSON.stringify(results))
}finally{await browser?.close();rmSync(root,{recursive:true,force:true})}
