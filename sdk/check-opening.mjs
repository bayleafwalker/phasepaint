// Exercise byte ceilings before requesting the camera and before starting Wasm.
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {build} from './build.mjs'
import {fixtures} from './portable-check.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-opening-'))
const path=name=>join(root,name)
let browser
try{
  await build(root)
  fixtures(root)
  const wire=statSync(path('lfb.pp')).size
  const decoded=6260
  writeFileSync(path('index.html'),`<!doctype html><script type=module src="./element.mjs"></script>
    <style>phase-paint{display:block;height:70px}</style><main></main>`)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.route('**/*',route=>route.fulfill({path:path(new URL(route.request().url()).pathname.slice(1))}))
  await page.goto('https://gallery.test/index.html')
  await page.evaluate(()=>{
    window.errors=[]
    window.ready=window.calls=window.reads=0
    const fetch=window.fetch,instantiate=WebAssembly.instantiate
    window.fetch=(url,options)=>{
      if(String(url).endsWith('.resume'))reads++
      return fetch(url,options)
    }
    WebAssembly.instantiate=async(...args)=>{
      calls++
      if(window.hold)await new Promise(resolve=>window.release=resolve)
      return instantiate(...args)
    }
    document.addEventListener('viewready',()=>ready++,true)
    document.addEventListener('error',e=>errors.push(e.detail.message),true)
    window.add=(limit,maxBytes,maxDecodedBytes,count)=>{
      const group=document.createElement('section')
      group.dataset.phaseOpening=limit
      for(let i=0;i<count;i++){
        const card=document.createElement('phase-paint')
        card.setAttribute('suspend-after',10)
        card.setAttribute('src','lfb.pp')
        card.setAttribute('view-src','lfb-97.resume')
        card.setAttribute('playback-limits',JSON.stringify({maxBytes,maxDecodedBytes}))
        group.append(card)
      }
      document.querySelector('main').append(group)
    }
  })
  await page.evaluate(([w,d])=>{
    add(w+d-1,w,d,1)
    add(w+d,w-1,d,1)
    add(w+d,w,d-1,1)
  },[wire,decoded])
  await page.waitForFunction(()=>errors.length===3)
  const failures=await page.evaluate(()=>({errors,reads,calls}))
  assert.equal(failures.reads,2,JSON.stringify(failures))
  assert.equal(failures.calls,0)
  assert.ok(failures.errors.some(s=>s.includes('opening bytes')))
  assert.ok(failures.errors.some(s=>s.includes('Oversized asset')))
  assert.ok(failures.errors.some(s=>s.includes('decoded size')))
  await page.evaluate(([w,d])=>{window.hold=true;add(w+d,w,d,1)},[wire,decoded])
  await page.waitForFunction(()=>window.release)
  await page.evaluate(()=>{
    const group=document.querySelector('section:last-child')
    group.append(group.firstChild.cloneNode(true),group.firstChild.cloneNode(true))
    return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))
  })
  assert.equal(await page.evaluate(()=>reads),3)
  await page.evaluate(()=>{
    document.querySelector('section:last-child phase-paint:nth-child(2)').remove()
    window.hold=false
    release()
  })
  await page.waitForFunction(()=>ready===2)
  assert.deepEqual(await page.evaluate(()=>[reads,calls,errors.length]),[4,2,3])
  console.log({wire,decoded,failures})
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
