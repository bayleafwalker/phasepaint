// Feed a local Chromium instance only the two runtime files and our packs.
// This times in-memory playback. No artificial link throttling or network.
import {chromium} from 'playwright'
import {readFileSync as file} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const root=process.argv[2]
const {order,ticks,scenes}=JSON.parse(file(join(root,'plan.json')))
const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']})
try{
  const page=await browser.newPage()
  const origin='https://river.test'
  const assets=new Map()
  for(const name of ['program.mjs','life.wasm'])
    assets.set('/'+name,file(new URL('../../experiments/living/lifeblood/'+name,import.meta.url)))
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin)return route.abort()
    if(url.pathname==='/')return route.fulfill({body:'<!doctype html>',contentType:'text/html',
      headers:{'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'}})
    const body=assets.get(url.pathname)
    if(!body)return route.abort()
    return route.fulfill({body,contentType:url.pathname.endsWith('.mjs')?'text/javascript':'application/octet-stream'})
  })
  const results={}
  for(const scene of scenes){
    for(const mode of order[0])assets.set('/'+mode,file(join(root,scene,mode,'demo.qfp.gz')))
    assets.set('/expected',file(join(root,scene,'expected')))
    await page.goto(origin)
    results[scene]=await page.evaluate(async({order,ticks})=>{
      if(!crossOriginIsolated)throw Error('Missing timer isolation')
      const {openProgram}=await import('/program.mjs')
      const get=async path=>new Uint8Array(await (await fetch('/'+path)).arrayBuffer())
      const wasm=await get('life.wasm')
      const expected=await get('expected')
      const variants={},result={}
      for(const mode of order[0]){
        variants[mode]=await get(mode)
        result[mode]=[]
      }
      let canonical
      for(const [index,row] of [order[0],...order].entries())for(const mode of row){
        const bytes=variants[mode]
        const start=performance.now()
        const raw=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
        const inflated=performance.now()
        const p=await openProgram(wasm,raw)
        const opened=performance.now()
        p.draw(0)
        const drawn=performance.now()
        const restored=p.copyProgram()
        if(!canonical)canonical=restored
        if(restored.length!==canonical.length||!restored.every((b,i)=>canonical[i]===b))
          throw Error('Reader expanded different words')
        const pixel=4*((p.height>>1)*p.width+(p.width>>1))
        const probes=new Uint8Array(4*ticks.length)
        const begin=performance.now()
        for(const [i,t] of ticks.entries()){
          const rgba=p.draw(t)
          probes.set(rgba.subarray(pixel,pixel+4),4*i)
        }
        const seek=(performance.now()-begin)/ticks.length
        if(probes.length!==expected.length||!probes.every((b,i)=>b===expected[i]))
          throw Error('Native and Wasm seek probes differ')
        if(index)result[mode].push([inflated-start,opened-inflated,drawn-start,seek].map(n=>Number(n.toFixed(6))))
      }
      return result
    },{order,ticks})
    assert.equal(results[scene].plain.length,order.length)
  }
  console.log(JSON.stringify({version:browser.version(),results}))
}finally{await browser.close()}
