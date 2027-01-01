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
  browser=await chromium.launch({executablePath:process.env.CHROME,args:['--js-flags=--expose-gc']})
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
    window.add=(limit,maxBytes,maxDecodedBytes,count,maxLinearBytes)=>{
      const group=document.createElement('section')
      group.dataset.phaseOpening=limit
      for(let i=0;i<count;i++){
        const card=document.createElement('phase-paint')
        card.setAttribute('suspend-after',10)
        card.setAttribute('src','lfb.pp')
        card.setAttribute('view-src','lfb-97.resume')
        card.setAttribute('playback-limits',JSON.stringify({maxBytes,maxDecodedBytes,maxLinearBytes}))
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
  // The compressed snapshot must remain charged even when the arena is gone.
  await page.evaluate(([w,d])=>{
    // Track distinct backing buffers, including subarrays. The earlier
    // views predate instrumentation and cannot affect this count.
    window.buffers=[]
    window.Uint8Array=new Proxy(Uint8Array,{construct(target,args){
      const array=Reflect.construct(target,args)
      if([w,d].includes(array.buffer.byteLength))buffers.push(new WeakRef(array.buffer))
      return array
    }})
    document.querySelector('main').replaceChildren()
    window.errors=[]
    window.calls=window.ready=0
    add(w+d,w,d,1)
    window.sourceGroup=document.querySelector('section')
    sourceGroup.dataset.phaseSources=w
  },[wire,decoded])
  await page.waitForFunction(()=>ready===1)
  await page.evaluate(()=>{
    window.card=sourceGroup.firstChild
    window.snapshot=card.querySelector('canvas').toDataURL()
    card.addEventListener('residencychange',e=>window.state=e.detail.state)
    card.style.transform='translateY(2000px)'
  })
  await page.waitForFunction(()=>window.state==='suspended')
  await page.evaluate(()=>{
    window.next=card.cloneNode(false)
    next.style.transform=''
    sourceGroup.append(next)
  })
  await page.waitForFunction(()=>errors.length||ready>1)
  assert.deepEqual(await page.evaluate(()=>[ready,calls,errors.length]),[1,1,1])
  assert.match(await page.evaluate(()=>errors[0]),/source bytes/)
  const retained=()=>page.evaluate(async()=>{
    for(let i=0;i<4;i++){await new Promise(r=>setTimeout(r,20));gc()}
    return [...new Set(buffers.map(ref=>ref.deref()).filter(Boolean))].map(buf=>buf.byteLength)
  })
  await page.evaluate(d=>{window.control=new Uint8Array(d)},decoded)
  assert.deepEqual((await retained()).sort((a,b)=>a-b),[wire,decoded])
  await page.evaluate(()=>{window.control=null})
  assert.deepEqual(await retained(),[wire])
  await page.context().setOffline(true)
  await page.evaluate(()=>{card.style.transform=''})
  await page.waitForFunction(()=>window.state==='resident')
  await page.waitForFunction(()=>card.querySelector('canvas').toDataURL()===snapshot)
  await page.context().setOffline(false)
  await page.evaluate(()=>{card.remove();next.replaceWith(next.cloneNode(false))})
  await page.waitForFunction(()=>ready===2)
  assert.equal(await page.evaluate(()=>calls),3)
  assert.deepEqual(await retained(),[wire])
  await page.evaluate(()=>sourceGroup.remove())
  assert.deepEqual(await retained(),[])
  // Restore competes for the same byte allowance as a new open, even
  // with both decoder slots free and both compressed sources retained.
  await page.evaluate(([w,d])=>{
    window.ready=window.parked=window.restored=0
    document.addEventListener('residencychange',e=>{
      if(e.detail.state==='suspended')parked++
      if(e.detail.state==='resident')restored++
    },true)
    const arena=19*65536
    // Two inputs fit easily, but only one complete decoder fits.
    add(w+d+arena,w,d,2,arena)
  },[wire,decoded])
  await page.waitForFunction(()=>ready===2)
  await page.evaluate(()=>{document.querySelector('main').style.transform='translateY(2000px)'})
  await page.waitForFunction(()=>parked===2)
  await page.context().setOffline(true)
  await page.evaluate(()=>{
    window.hold=true
    window.calls=0
    document.querySelector('main').style.transform=''
  })
  await page.waitForFunction(()=>calls>=1)
  await page.waitForTimeout(100)
  assert.equal(await page.evaluate(()=>calls),1)
  await page.evaluate(()=>{window.hold=false;release()})
  await page.waitForFunction(()=>restored===2)
  assert.equal(await page.evaluate(()=>calls),2)
  await page.context().setOffline(false)
  const prior=await page.evaluate(()=>reads)
  await page.evaluate(([w,d])=>add(w+d+19*65536-1,w,d,1,19*65536),[wire,decoded])
  await page.waitForFunction(()=>errors.some(e=>e.includes('opening bytes')))
  assert.equal(await page.evaluate(()=>reads),prior)
  console.log({wire,decoded,failures})
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
