// Alternate raw and gzip sources of identical programs. Keep rendering and
// validation outside the timed interval. No camera or network on resume.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gunzipSync,gzipSync} from 'node:zlib'
import {chromium} from 'playwright'
import {buildLayers} from './build.mjs'
import {pattern} from './layer-fixture.mjs'
import {packMedia} from './media/index.mjs'
import {openEdition} from './request.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-source-'))
const path=name=>join(root,name)
let browser
try{
  buildLayers(root)
  writeFileSync(path('index.html'),'<!doctype html><title>Source replay</title>')
  browser=await chromium.launch({executablePath:process.env.CHROME})
  console.log(browser.version())
  const life=readFileSync(path('life.wasm'))
  for(const [name,raw] of [
    ['mole',gunzipSync(readFileSync('experiments/living/lifeblood/programs/north-mole.qfp.gz'))],
    ['pattern',pattern(2)]
  ]){
    const files=[]
    let reference
    for(const [id,payload] of [['raw',raw],['gzip',gzipSync(raw)]]){
      const wire=await packMedia(payload)
      const scene=await openEdition(wire,{life,privateRenderer:true})
      const record=scene.save({sample:617n,outputWidth:640,outputHeight:360})
      writeFileSync(path(id+'.pp'),wire)
      writeFileSync(path(id+'.pr'),record)
      const rgba=execFileSync('sdk/native/out/mole',[path(id+'.pp'),'--request',path(id+'.pr')])
      assert.equal(rgba.length,640*360*4)
      if(reference)assert.ok(reference.equals(rgba))
      reference=rgba
      files.push({id,bytes:wire.length,cap:scene.info.memory.maxLinearBytes})
      scene.close()
    }
    const page=await browser.newPage()
    await page.route('**/*',route=>route.fulfill({path:path(new URL(route.request().url()).pathname.slice(1))}))
    await page.goto('https://source.test/index.html')
    await page.evaluate(async files=>{
      const {load,get}=await import('./host.mjs')
      window.views=[]
      for(const {id,bytes,cap} of files){
        const scene=await load(id+'.pp',{portable:true,privateRenderer:true,limits:{maxLinearBytes:cap}})
        if(scene.info.retainedSourceBytes!==bytes)throw Error('Incorrect source charge')
        const view=await scene.createRenderer()
        const q=scene.restore(await get(id+'.pr'))
        view.suspend()
        views.push({view,q,ms:[]})
      }
    },files)
    const traffic=[]
    page.on('request',req=>traffic.push(req.url()))
    await page.context().setOffline(true)
    const digest=Array.from(createHash('sha256').update(reference).digest())
    if(process.env.INJECT_PIXEL)digest[0]^=1
    const timings=await page.evaluate(async digest=>{
      for(let i=0;i<22;i++){
        for(const {view,q,ms} of (i%2?[...views].reverse():views)){
          const start=performance.now()
          await view.resume()
          const elapsed=performance.now()-start
          const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',view.draw(q)))
          if(hash.some((v,j)=>v!==digest[j]))throw Error('Native pixel mismatch')
          if(i>=2)ms.push(elapsed)
          view.suspend()
        }
      }
      return views.map(({ms})=>ms.sort((a,b)=>a-b))
    },digest)
    assert.deepEqual(traffic,[])
    console.log(name,files.map((file,i)=>{
      const t=timings[i]
      return {...file,medianMs:(t[9]+t[10])/2,p95Ms:t[18]}
    }))
    await page.close()
  }
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
