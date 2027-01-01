// Alternate between nearby views and then visit a third view under pressure.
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
import {openEdition} from './request.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-scroll-'))
const path=name=>join(root,name)
let browser
try{
  buildLayers(root)
  const wire=await packMedia(gzipSync(pattern(2)))
  const scene=await openEdition(wire,{life:readFileSync(path('life.wasm')),privateRenderer:true})
  const charge=scene.info.memory.maxLinearBytes+640*360*8
  const samples=[617,0,287],hashes=[]
  writeFileSync(path('scene.pp'),wire)
  for(const sample of samples){
    const record=path(sample+'.pr')
    writeFileSync(record,scene.save({sample,outputWidth:640,outputHeight:360}))
    const pixels=execFileSync('sdk/native/out/mole',[path('scene.pp'),'--request',record])
    assert.equal(pixels.length,640*360*4)
    hashes.push(Array.from(createHash('sha256').update(pixels).digest()))
  }
  scene.close()
  assert.equal(new Set(hashes.map(String)).size,3)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  async function run(delay,dwell){
    const page=await browser.newPage({viewport:{width:720,height:410}})
    page.setDefaultTimeout(2500)
    const errors=[],traffic=[]
    await page.addInitScript(()=>{
      window.failures=[]
      for(const type of ['error','restoreerror','suspenderror'])
        document.addEventListener(type,e=>failures.push(e.detail?.message??type),true)
    })
    page.on('pageerror',e=>errors.push(String(e)))
    await page.route('**/*',route=>route.fulfill({path:path(new URL(route.request().url()).pathname.slice(1))}))
    writeFileSync(path('index.html'),`<!doctype html><script type=module src="./element.mjs"></script>
      <style>body{margin:0}section{height:600px}phase-paint{display:block;height:390px}</style>
      <main data-phase-budget="${charge*2}">`+samples.map(n=>`<section>
        <phase-paint src="scene.pp" view-src="${n}.pr" suspend-after="${delay}" stats></phase-paint>
      </section>`).join('')+'<section></section></main>')
    await page.addInitScript(()=>{
      window.restores=window.decodes=0
      const instantiate=WebAssembly.instantiate
      WebAssembly.instantiate=(...args)=>{decodes++;return instantiate(...args)}
      document.addEventListener('residencychange',e=>{if(e.detail.state==='restoring')restores++},true)
      document.addEventListener('framesubmit',e=>{e.target.submitted=performance.now()},true)
    })
    await page.goto('https://scroll.test/index.html')
    await page.evaluate(()=>{window.cards=[...document.querySelectorAll('phase-paint')]})
    for(let i=0;i<3;i++){
      await page.evaluate(i=>scrollTo(0,i*600),i)
      await page.waitForFunction(i=>cards[i].submitted,i)
    }
    const indices=()=>page.evaluate(()=>cards.flatMap((card,i)=>card.querySelector('canvas').width?[i]:[]))
    if(delay>=1000)assert.deepEqual(await indices(),[1,2])
    const cold=await page.evaluate(()=>decodes)
    assert.equal(cold,3)
    page.on('request',req=>traffic.push(req.url()))
    await page.context().setOffline(true)
    const rows=[]
    for(const i of [1,2,1,2,1,2,0,2,0,2,0,2]){
      await page.waitForTimeout(dwell)
      const row=await page.evaluate(async({i,sample,expected})=>{
        const el=cards[i],before=restores
        const start=performance.now()
        scrollTo(0,600*i)
        let timer
        try{
          await Promise.race([el.seek(sample),new Promise((_,reject)=>{
            timer=setTimeout(()=>reject(Error('Visible seek stalled')),2500)
          })])
        }finally{clearTimeout(timer)}
        const ms=el.submitted-start
        const c=el.querySelector('canvas')
        const rgba=c.getContext('2d').getImageData(0,0,c.width,c.height).data
        const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',rgba))
        if(ms<0||hash.some((v,j)=>v!==expected[j]))throw Error('Stale or incorrect frame')
        return {ms,restores:restores-before,views:cards.filter(c=>c.querySelector('canvas').width).length}
      },{i,sample:samples[i],expected:hashes[i]})
      assert.ok(row.views<=2)
      rows.push(row)
    }
    const count=rows.reduce((n,r)=>n+r.restores,0)
    if(delay>=1000)assert.equal(count,1)
    if(delay===0||delay<dwell)assert.equal(count,rows.length)
    await page.evaluate(()=>scrollTo(0,1800))
    if(delay<=1000)await page.waitForFunction(()=>cards.every(c=>!c.querySelector('canvas').width))
    assert.deepEqual(await page.evaluate(()=>failures),[])
    assert.deepEqual(errors,[])
    assert.deepEqual(traffic,[])
    const times=rows.map(r=>r.ms).sort((a,b)=>a-b)
    console.log({delay,dwell,cold,restores:count,maxSampledBytes:charge*Math.max(...rows.map(r=>r.views)),
      median:(times[5]+times[6])/2,max:times.at(-1)})
    await page.close()
  }
  await run(30000,50)
  await run(0,50)
  await run(1000,50)
  await run(150,250)
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
