// Exercise failed Wasm growth before changing an already presented canvas.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {build} from './build.mjs'
import {packMedia} from './media/index.mjs'
import {pattern} from './layer-fixture.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-pressure-')),file=name=>join(root,name)
let browser
try{
  await build(root)
  writeFileSync(file('layers.pp'),await packMedia(pattern(1),{clocks:['sun','rain']}))
  writeFileSync(file('pressure.html'),`<!doctype html>
    <style>phase-paint{display:block;width:200px;height:135px}canvas{width:200px}</style>
    <script type=module src="./element.mjs"></script>
    ${['light','layers','light'].map(name=>`<phase-paint stats suspend-after="0"
      quality="responsive" src="${name}.pp" ${name==='layers'?
        'updates="auto" playback-limits=\'{"maxPixels":230400}\'':''}></phase-paint>`).join('')}`)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage({viewport:{width:1900,height:800}})
  page.setDefaultTimeout(6000)
  const requests=[],errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  await page.route('https://pressure.test/**',route=>{
    const name=new URL(route.request().url()).pathname.slice(1)
    requests.push(name)
    return route.fulfill({path:file(name)})
  })
  await page.addInitScript(()=>{
    window.failures=[]
    window.fatal=[]
    window.draws=[]
    window.growth=0
    window.parked=false
    document.addEventListener('residencychange',e=>{if(e.detail.state==='suspended')window.parked=true},true)
    const grow=WebAssembly.Memory.prototype.grow
    WebAssembly.Memory.prototype.grow=function(n){
      if(window.deny&&n){growth++;throw RangeError('Simulated allocation failure')}
      return grow.call(this,n)
    }
    document.addEventListener('resizeerror',e=>failures.push(e.detail.code),true)
    document.addEventListener('error',e=>{if(e.target.localName==='phase-paint')fatal.push(e.detail.message)},true)
    document.addEventListener('framesubmit',e=>{
      draws.push(e.detail.submitMs)
      window.lastSubmit=performance.now()
    },true)
  })
  await page.goto('https://pressure.test/pressure.html')
  await page.waitForFunction(()=>draws.length===3||fatal.length)
  const count=requests.length
  await page.context().setOffline(true)
  await page.evaluate(async()=>{
    window.cards=[...document.querySelectorAll('phase-paint')]
    window.resize=w=>cards.forEach(el=>{el.style.width=w+'px'})
    await Promise.all(cards.map((el,i)=>el.seek(617+i)))
    await cards[1].setPhases({sun:[1,3]})
    window.snapshot=()=>cards.map(el=>[String(el.saveView()),el.querySelector('canvas').toDataURL()])
    window.original=snapshot()
    window.deny=true
  })
  // A rejected explicit transfer must not pin the grid or start a retry.
  await assert.rejects(page.evaluate(()=>cards[0].setView({sample:8n,outputWidth:1720,outputHeight:720})),
    /Simulated allocation failure/)
  assert.ok(await page.evaluate(()=>JSON.stringify(snapshot())===JSON.stringify(original)))
  await page.evaluate(()=>resize(1720))
  await page.waitForFunction(()=>failures.length===3||fatal.length)
  assert.deepEqual(await page.evaluate(()=>fatal),[])
  assert.ok(await page.evaluate(()=>JSON.stringify(snapshot())===JSON.stringify(original)))
  await page.evaluate(()=>{window.deny=false})
  const settled=w=>page.waitForFunction(w=>cards.every((el,i)=>el.querySelector('canvas')?.width===Math.min(w,i===1?640:1720)),w)
  await settled(1720)
  async function parity(){
    const frames=await page.evaluate(()=>Promise.all(cards.map(async el=>{
      const c=el.querySelector('canvas')
      const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data
      return {record:Array.from(el.saveView()),name:el.getAttribute('src'),
        hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)))}
    })))
    for(const {record,name,hash} of frames){
      writeFileSync(file('request.pr'),Buffer.from(record))
      const pixels=execFileSync('sdk/native/out/mole',[file(name),'--request',file('request.pr')],{maxBuffer:6*1024*1024})
      assert.deepEqual(hash,Array.from(createHash('sha256').update(pixels).digest()))
    }
  }
  await parity()
  await page.evaluate(()=>{draws.length=0})
  const batches=[]
  for(let i=0;i<20;i++){
    const w=i%2?1720:200
    await page.evaluate(w=>{window.start=performance.now();resize(w)},w)
    await settled(w)
    batches.push(await page.evaluate(()=>lastSubmit-start))
    if(i===0||i===19)await parity()
  }
  const times=await page.evaluate(()=>draws)
  assert.equal(times.length,60)
  assert.deepEqual(await page.evaluate(()=>failures),Array(3).fill('PP_WORK_LIMIT'))
  // Start with a fresh arena on each card. A smaller layout cancels
  // stale retries and hiding an element must defer all growth.
  await page.evaluate(()=>resize(200))
  await settled(200)
  await page.evaluate(()=>{
    for(const el of cards)if(!el.trimScratch(32*1024**2))throw Error('Missing scratch')
    window.deny=true
    resize(1720)
  })
  await page.waitForFunction(()=>failures.length===6)
  await page.evaluate(()=>{
    cards[0].style.width='200px'
    cards[1].style.transform='translateY(2000px)'
    cards[2].remove()
  })
  await page.waitForFunction(()=>window.parked,null,{timeout:1500})
  const stopped=await page.evaluate(()=>growth)
  await page.waitForTimeout(400)
  assert.equal(await page.evaluate(()=>growth),stopped)
  await page.evaluate(()=>{
    window.deny=false
    cards[1].style.transform=''
  })
  await page.waitForFunction(()=>cards[1].querySelector('canvas')?.width===640)
  assert.equal(await page.evaluate(()=>cards[0].querySelector('canvas').width),200)
  // Keep the remaining indexed card under pressure through all retries.
  await page.evaluate(()=>{window.deny=true;cards[0].style.width='1700px'})
  await page.waitForFunction(()=>failures.length>=10,null,{timeout:9000})
  await page.waitForTimeout(500)
  assert.equal(await page.evaluate(()=>failures.length),10)
  assert.equal(await page.evaluate(()=>cards[0].querySelector('canvas').width),200)
  await page.evaluate(()=>{window.deny=false;cards[0].style.width='1720px'})
  await page.waitForFunction(()=>cards[0].querySelector('canvas').width===1720)
  assert.deepEqual(await page.evaluate(()=>fatal),[])
  assert.deepEqual(errors,[])
  assert.equal(requests.length,count)
  const summary=values=>{
    values.sort((a,b)=>a-b)
    return {median:values[values.length>>1],p95:values[Math.ceil(.95*values.length)-1],max:values.at(-1)}
  }
  console.log({submissions:summary(times),batchToLastSubmit:summary(batches)})
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
