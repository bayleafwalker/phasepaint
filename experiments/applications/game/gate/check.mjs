import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {revision,vector} from './state.mjs'

const browser=await chromium.launch({executablePath:process.env.CHROME})
const url='https://gate.invalid/applications/game/gate/index.html'
const files=['index.html','watch.mjs','state.mjs','demo.qfp.gz',
  '../../../living/lifeblood/program.mjs','../../../living/lifeblood/life.wasm']
const errors=[]
let broken=false
try{
  const c=await browser.newContext({offline:true,reducedMotion:'reduce',viewport:{width:375,height:800}})
  c.setDefaultTimeout(7500)
  await c.route('**/*',r=>{
    const f=files.find(n=>new URL(n,url).href===r.request().url())
    if(!f)return r.abort()
    if(broken&&f==='demo.qfp.gz')return r.fulfill({body:'broken'})
    return r.fulfill({path:fileURLToPath(new URL(f,import.meta.url)),
      contentType:f.endsWith('.mjs')?'text/javascript':f.endsWith('html')?'text/html':'application/octet-stream'})
  })
  const page=async init=>{
    const p=await c.newPage()
    p.on('pageerror',e=>errors.push(e.message))
    if(init)await p.addInitScript(init)
    await p.goto(url)
    await p.waitForSelector('#controls')
    return p
  }
  const lamp=(p,id,on)=>p.waitForSelector('#'+id+'[aria-pressed='+on+']')
  const visit=async(p,ms,bits)=>{
    await p.locator('#time').fill(String(ms))
    const rgb=await p.locator('#bay').evaluate(canvas=>{
      const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)
      return new Uint8Array(pixels.data.buffer).toBase64()
    })
    const ref=execFileSync(process.env.PLAYER,['--draw-phases','demo',...vector(ms,bits).flat().map(String)],
      {env:{...process.env,PP_PACK_DIR:fileURLToPath(new URL('.',import.meta.url))}})
    assert(ref.equals(Buffer.from(rgb,'base64')),'native view '+bits)
  }
  const a=await page(),b=await page()
  console.log("Both visitors ready")
  const read=()=>a.evaluate(async()=>{
    if(!window.reader)window.reader=await (await import('./state.mjs')).connect()
    return window.reader()
  })
  await visit(a,2250,0)
  await a.click('#preview')
  await a.click('#west')
  await visit(a,1111,1)
  await lamp(b,'west',false)
  assert.equal((await read()).serial,0)
  await a.click('#preview')
  await Promise.all([a.click('#west'),b.click('#east')])
  await lamp(a,'east',true);await lamp(b,'west',true)
  await visit(a,2250,3)
  console.log("Concurrent lamp states agree")
  assert.equal((await read()).serial,2)
  await a.click('#preview')
  await b.click('#east')
  await lamp(b,'east',false)
  await visit(a,2250,3)
  await a.click('#preview')
  await lamp(a,'east',false)
  // A new document a day later must restore the switch independently of the clock.
  await a.addInitScript(()=>{const d=Date.now;Date.now=()=>d()+86400000})
  await a.reload()
  await lamp(a,'west',true)
  await visit(a,2250,1)
  await a.click('#undo')
  await lamp(b,'east',true)
  await b.click('#redo')
  await lamp(a,'east',false)
  const download=a.waitForEvent('download',{timeout:10000})
  console.log("Undo and redo across tabs passed")
  await a.click('#save')
  const copy=readFileSync(await (await download).path())
  await a.click('#reset');await a.click('#cancel')
  await lamp(a,'west',true)
  await a.click('#reset');await a.click('#erase')
  await lamp(b,'west',false)
  assert.equal((await read()).history.length,1)
  const file=buf=>a.locator('#file').setInputFiles({name:'lights.json',mimeType:'application/json',buffer:buf})
  const serial=(await read()).serial
  await file(Buffer.from('{}'))
  await a.waitForFunction(()=>document.querySelector('#notice').textContent.includes('Invalid lights'))
  assert.equal((await read()).serial,serial)
  await file(copy)
  await lamp(b,'west',true)
  await a.click('#undo')
  await lamp(b,'west',false)
  console.log("Backup, reset and import passed")
  const old=await read()
  await a.evaluate(()=>{
    const put=IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put=function(...args){
      IDBObjectStore.prototype.put=put
      this.transaction.abort()
      return put.apply(this,args)
    }
  })
  await a.click('#east')
  await a.waitForFunction(()=>document.querySelector('#notice').textContent.includes('Could not save'))
  assert.deepEqual(await read(),old)
  await lamp(a,'east',false)
  const fallback=await page(()=>Object.defineProperty(window,'indexedDB',{get(){throw Error('disabled')}}))
  await fallback.click('#east')
  await visit(fallback,333,2)
  assert.match(await fallback.textContent('#status'),/tab only/)
  await lamp(a,'east',false)
  assert(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  // Damage a record in the isolated test profile. A read must not replace it.
  await a.evaluate(key=>new Promise((resolve,reject)=>{
    const req=indexedDB.open('phasepaint-gate',1)
    req.onsuccess=()=>{
      const tx=req.result.transaction('visits','readwrite')
      tx.objectStore('visits').put({broken:true},key)
      tx.oncomplete=()=>resolve()
      tx.onabort=()=>reject(tx.error)
    }
  }),revision)
  await a.reload()
  await a.waitForSelector('#west:disabled')
  await assert.rejects(read(),/Damaged/)
  await a.click('#preview')
  await a.click('#west')
  await a.click('#preview')
  await assert.rejects(read(),/Damaged/)
  await a.click('#reset');await a.click('#erase')
  await a.waitForSelector('#west:enabled')
  assert.equal((await read()).index,0)
  broken=true
  await b.reload()
  await b.waitForFunction(()=>document.querySelector('#notice').textContent.includes('edition has changed'))
  assert(await b.locator('#controls').isHidden())
  assert.deepEqual(errors,[])
  console.log('Offline lamps, native RGB, concurrent tabs, preview, reload, history, reset, import, bad storage and damaged art passed')
}finally{await browser.close()}
