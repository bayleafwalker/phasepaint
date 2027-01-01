// Verify live output changes without reopening an edition or changing its clocks.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {build} from './build.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-resize-')),file=name=>join(root,name)
const repeats=Number(process.env.PP_PROFILE??0),results=[]
assert.ok(Number.isInteger(repeats)&&repeats>=0&&repeats<=31)
let browser
try{
  await build(root)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const fixtures=[['light',1720,720],['north-mole',96,48],['light',1720,720,60000],['light',1720,720,'lease']]
  for(const [kind,width,height,limit] of repeats?Array(repeats).fill(fixtures[0]):fixtures){
    const page=await browser.newPage({viewport:{width:1900,height:950}})
    page.setDefaultTimeout(5000)
    const errors=[],requests=[]
    page.on('pageerror',e=>errors.push(String(e)))
    await page.route('https://resize.test/**',route=>{
      const name=new URL(route.request().url()).pathname.slice(1)
      requests.push(name)
      return route.fulfill({path:name==='pack.wasm'&&process.env.PP_WASM||file(name)})
    })
    const small=kind==='light'?335:48
    writeFileSync(file('card.html'),`<!doctype html>
      <style>phase-paint{display:block;width:${small}px}canvas{display:block;width:100%}</style>
      <script type=module src="./element.mjs"></script>
      <main ${limit==='lease'?'data-phase-budget="64000000"':''}>
      <phase-paint portable stats suspend-after="0" quality="responsive" updates="auto"
        ${limit===60000?'playback-limits=\'{"maxPixels":60000}\'':''} src="${kind}.pp"></phase-paint></main>`)
    await page.addInitScript(profile=>{
      window.frames=[]
      window.states=[]
      window.arenas=[]
      window.cost={}
      function timed(fn,name){
        return function(...args){
          const start=performance.now()
          const value=Reflect.apply(fn,this,args)
          cost[name]=(cost[name]??0)+performance.now()-start
          return value
        }
      }
      if(profile)for(const [proto,names] of [
        [WebAssembly.Memory.prototype,['grow']],
        [CanvasRenderingContext2D.prototype,['createImageData','putImageData']],
        [Uint8Array.prototype,['set']]
      ])for(const name of names)proto[name]=timed(proto[name],name)
      const instantiate=WebAssembly.instantiate
      WebAssembly.instantiate=async(...args)=>{
        const value=await instantiate(...args)
        arenas.push(new WeakRef(value.instance.exports.memory))
        if(profile){
          const exports={...value.instance.exports}
          for(const name of ['q_draw','q_compact','q_view','q_index','q_chunk'])
            exports[name]=timed(exports[name],name)
          return {module:value.module,instance:{exports}}
        }
        return value
      }
      document.addEventListener('framesubmit',e=>frames.push(e.detail),true)
      document.addEventListener('residencychange',e=>states.push(e.detail.state),true)
    },!!repeats)
    await page.goto('https://resize.test/card.html')
    await page.waitForFunction(()=>frames.length)
    await page.evaluate(async()=>{
      window.el=document.querySelector('phase-paint')
      await el.seek(617)
      if(el.inspectView().clocks.length)await el.setPhases({turn:[1,3],swell:[2,5]})
      window.original=el.inspectView().request
    })
    const initial=requests.length
    await page.context().setOffline(true)
    async function check(expected,expectedHeight=Math.round(height*expected/width)){
      const result=await page.evaluate(async()=>{
        const c=el.querySelector('canvas'),q=el.inspectView().request
        const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data
        return {q,original,w:c.width,h:c.height,record:Array.from(el.saveView()),
          hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data))),
          count:arenas.length,bytes:arenas.at(-1).deref()?.buffer.byteLength,ms:frames.at(-1).submitMs}
      })
      assert.deepEqual([result.w,result.h],[expected,expectedHeight])
      assert.deepEqual(result.q,{...result.original,outputWidth:expected,outputHeight:expectedHeight})
      writeFileSync(file('view.pr'),Buffer.from(result.record))
      const pixels=execFileSync('sdk/native/out/mole',[file(kind+'.pp'),'--request',file('view.pr')],{maxBuffer:6*1024*1024})
      assert.deepEqual(result.hash,Array.from(createHash('sha256').update(pixels).digest()))
      return [result.count,result.bytes,result.ms]
    }
    async function resize(w){
      const start=await page.evaluate(w=>{el.style.width=w+'px';return frames.length},w)
      await page.waitForFunction(n=>frames.length>n,start)
      await page.waitForTimeout(100)
      assert.equal(await page.evaluate(()=>frames.length),start+1)
    }
    const before=await check(small)
    if(limit==='lease'){
      assert.equal(await page.evaluate(()=>el.trimScratch(24*1024**2)),0)
      const admitted=await page.evaluate(()=>el.fitPlayback({...original,outputWidth:1720,outputHeight:720}))
      assert.deepEqual([admitted.request.outputWidth,admitted.request.outputHeight],[323,135])
      assert.ok(admitted.work.outputBytes<=4*335*140)
    }
    if(repeats)await page.evaluate(()=>{window.openCost=cost;window.cost={}})
    await resize(width)
    const large=limit?Math.round(width*3/16):width
    const peak=await check(large,limit?Math.round(height*3/16):height)
    if(repeats){
      const metrics=await page.evaluate(()=>({index:openCost.q_index,unpack:openCost.q_chunk,...cost}))
      assert.ok(metrics.q_draw>0&&metrics.index>0&&metrics.unpack>0&&'grow' in metrics&&'putImageData' in metrics)
      results.push({...metrics,submit:peak[2]})
      await page.close()
      continue
    }
    await resize(small)
    const back=await check(small)
    assert.equal(before[0],peak[0])
    assert.equal(before[0],back[0])
    let released=0
    if(kind==='light'&&!limit){
      assert.ok(peak[1]>before[1]&&back[1]===peak[1])
      await assert.rejects(page.evaluate(()=>el.trimScratch(-1)),/Invalid trim budget/)
      assert.equal(await page.evaluate(()=>el.trimScratch(0)),0)
      released=await page.evaluate(()=>el.trimScratch(24*1024**2))
      assert.ok(released>=peak[1]-before[1])
      await check(small)
      await page.evaluate(()=>el.seek(617))
      await check(small)
      await page.evaluate(()=>el.play())
      assert.equal(await page.evaluate(()=>el.trimScratch(24*1024**2)),0)
      await page.evaluate(async()=>{el.pause();await el.seek(617)})
    }
    await page.evaluate(()=>{el.style.transform='translateY(2000px)'})
    await page.waitForFunction(()=>states.includes('suspended'))
    const n=await page.evaluate(w=>{el.style.width=w+'px';return frames.length},width)
    await page.waitForTimeout(100)
    assert.equal(await page.evaluate(()=>frames.length),n)
    await page.evaluate(()=>{el.style.transform=''})
    await page.waitForFunction(n=>frames.length>n,n)
    await check(large,limit?Math.round(height*3/16):height)
    // An explicit camera transfer owns the grid from now on.
    await page.evaluate(async()=>{await el.setView(original);el.style.width='22px'})
    await page.waitForTimeout(150)
    await check(small)
    assert.equal(requests.length,initial)
    assert.deepEqual(errors,[])
    console.log({kind,limit,before,peak,back,released})
    await page.close()
  }
  if(repeats)console.log({repeats,medianMs:Object.fromEntries(Object.keys(results[0]).map(k=>
    [k,+results.map(r=>r[k]).sort((a,b)=>a-b)[repeats>>1].toFixed(2)]))})
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
