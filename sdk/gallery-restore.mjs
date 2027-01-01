// Occupy one decode slot with a real detail request. Two compressed
// views must still restore in the other slot without another download.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {chromium} from 'playwright'

export async function checkRestore(file){
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  try{
    const page=await browser.newPage({viewport:{width:1000,height:700}})
    page.setDefaultTimeout(10000)
    const requests=[],errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.route('https://gallery.test/**',route=>{
      const name=new URL(route.request().url()).pathname.slice(1)
      requests.push(name)
      return route.fulfill({path:file(name)})
    })
    writeFileSync(file('restore.html'),`<!doctype html>
      <style>phase-paint{display:block;height:200px}canvas{width:290px;display:block}</style>
      <script type=module src="./element.mjs"></script>
      <phase-paint portable suspend-after="0" src="base.pp" detail-worker="reuse" detail-src="gzip.pp"></phase-paint>
      <phase-paint portable suspend-after="0" src="gzip.pp"></phase-paint>
      <phase-paint portable suspend-after="0" src="gzip.pp"></phase-paint>`)
    await page.addInitScript(()=>{
      window.ready=0
      document.addEventListener('viewready',()=>ready++,true)
    })
    await page.goto('https://gallery.test/restore.html')
    await page.waitForFunction(()=>ready===3)
    await page.evaluate(async()=>{
      window.views=Array.from(document.querySelectorAll('phase-paint'))
      window.parked=window.active=window.peak=0
      window.restored=[]
      for(const [index,el] of views.slice(1).entries()){
        await el.seek(617+index)
        el.addEventListener('residencychange',({detail:{state}})=>{
          if(state==='suspended')parked++
          if(state==='restoring')peak=Math.max(peak,++active)
          if(state==='resident'){active--;restored.push(performance.now()-start)}
        })
        el.style.transform='translateY(2000px)'
      }
    })
    await page.waitForFunction(()=>parked===2)
    await page.evaluate(()=>{
      const instantiate=WebAssembly.instantiate
      WebAssembly.instantiate=async(...args)=>{
        WebAssembly.instantiate=instantiate
        await new Promise(resolve=>{window.release=resolve})
        return instantiate(...args)
      }
      views[0].querySelectorAll('button')[1].click()
    })
    await page.waitForFunction(()=>!!window.release)
    const before=requests.length
    await page.evaluate(()=>{
      window.start=performance.now()
      for(const el of views.slice(1))el.style.transform=''
    })
    await page.waitForFunction(()=>restored.length===2)
    assert.equal(requests.length,before)
    const times=await page.evaluate(()=>({peak,active,ready,restored}))
    assert.equal(times.peak,1)
    assert.equal(times.active,0)
    assert.equal(times.ready,3)
    await page.evaluate(()=>release())
    await page.waitForFunction(()=>ready===4)
    const atDisconnect=requests.length
    await page.context().setOffline(true)
    const rows=await page.evaluate(async()=>Promise.all(views.map(async(el,i)=>{
      await el.seek(12345+i)
      const c=el.querySelector('canvas')
      const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data
      return {record:Array.from(el.saveView()),hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pixels)))}
    })))
    for(const {record,hash} of rows){
      writeFileSync(file('view.pr'),Buffer.from(record))
      const pixels=execFileSync('sdk/native/out/mole',[file('gzip.pp'),'--request',file('view.pr')])
      assert.deepEqual(hash,Array.from(createHash('sha256').update(pixels).digest()))
    }
    assert.equal(requests.length,atDisconnect)
    assert.deepEqual(errors,[])
    console.log('Two compressed restores during held upgrade, ms',times.restored.map(t=>t.toFixed(1)))
  }finally{await browser.close()}
}
