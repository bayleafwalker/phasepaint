// Rebuild the static viewer before running. Only the local route serves assets.
import {chromium} from 'playwright'
import {join,resolve} from 'node:path'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {memoryPlan} from './edition.mjs'

const dir=resolve(process.argv[2])
const wire=readFileSync(join(dir,'edition.pt'))
const native=memoryPlan(wire,'native'),web=memoryPlan(wire)
for(const bytes of [native.peak-1,native.peak]){
  const result=spawnSync(process.env.TILE_RENDER||'sdk/tiles/render',[dir,'0','1'],{
    env:{...process.env,PP_TILE_BUDGET:String(bytes)},stdio:['ignore','ignore','pipe']})
  assert.ifError(result.error)
  if(bytes<native.peak){
    assert.equal(result.status,1)
    assert.match(result.stderr.toString(),/exceeds budget/)
  }else assert.equal(result.status,0,result.stderr.toString())
}
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const page=await browser.newPage()
  const origin='https://tiles.test'
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin)return route.abort()
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html>'})
    return route.fulfill({path:join(dir,'site',url.pathname.slice(1))})
  })
  await page.goto(origin)
  // Hide during the first large asset request, before any renderer exists.
  // A bfcache pause must retain the lease. A true exit must cancel the read.
  const exit=await page.evaluate(async ground=>{
    const {sharedMemory}=await import('/edition.mjs')
    document.body.innerHTML='<canvas width="3840" height="2160"></canvas><input><button id="play"></button><button id="full"></button><output></output><p></p>'
    if(ground)document.querySelector('canvas').setAttribute('data-ground','')
    const get=window.fetch
    let retained=false,cancelled=false
    window.fetch=async (url,options)=>{
      if(url==='edition.pt')return get(url,options)
      window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}))
      retained=sharedMemory.stats.opening===1&&!options?.signal?.aborted
      window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))
      cancelled=options?.signal?.aborted===true
      throw new DOMException('Exit','AbortError')
    }
    await import('/watch.mjs')
    window.fetch=get
    return {retained,cancelled,used:sharedMemory.stats.used}
  },web.ground)
  assert.deepEqual(exit,{retained:true,cancelled:true,used:0})
  await page.reload()
  const result=await page.evaluate(async limits=>{
    const {openTiles,memoryPool}=await import('/edition.mjs')
    const {get}=await import('/host.mjs'),{open}=await import('/core.mjs')
    const memory=[],original=WebAssembly.instantiate
    WebAssembly.instantiate=async(...args)=>{
      const result=await original(...args)
      memory.push(result.instance.exports.memory)
      return result
    }
    const wire=await get('/edition.pt')
    const pool=memoryPool(limits.peak+limits.resident)
    function start(){
      const canvas=document.createElement('canvas')
      canvas.width=3840;canvas.height=2160
      if(limits.ground)canvas.setAttribute('data-ground','')
      return openTiles(wire,{pool,canvas,get,open})
    }
    const pending=start()
    const rejected=await start().then(()=>false,e=>/shared budget/.test(e.message))
    const left=await pending,right=await start()
    const sample=view=>view.tiles[0].renderer.draw({sample:0}).slice(0,4)
    const a=sample(left)
    left.close()
    const b=sample(right)
    right.close()
    return {rejected,matched:a.every((c,i)=>b[i]===c),stats:pool.stats,
      wasm:memory.map(m=>m.buffer.byteLength)}
  },web)
  assert(result.rejected&&result.matched)
  assert.equal(result.stats.peak,web.peak+web.resident)
  assert.equal(result.stats.used,0)
  assert.equal(result.wasm.length,18)
  assert.deepEqual(result.wasm.slice(0,9),result.wasm.slice(9))
  const observed=result.wasm.slice(0,9).reduce((a,b)=>a+b,0)
  assert.equal(observed,web.linear)
  console.log(JSON.stringify({native,web,observedLinearBytes:observed,twoViews:result.stats},null,2))
}finally{await browser.close()}
