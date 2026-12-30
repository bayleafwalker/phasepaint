import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import {build} from './build.mjs'
import {offline} from './offline.mjs'
import {openEdition} from './request.mjs'
import {verifyProbe} from './verify-probe.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-spatial-'))
const path=name=>join(root,name)
let browser
try{
  await build(root)
  const media=readFileSync(path('mail.pp'))
  await assert.rejects(offline(media),/backend/)
  const scene=await openEdition(media,{backend(){throw Error('unexpected draw')}})
  const record=scene.save({sample:(1n<<64n)-4n,
    viewport:{x:12460,y:16600,width:3440,height:1440},outputWidth:172,outputHeight:72})
  scene.close()
  writeFileSync(path('room.pr'),record)
  const file=await offline(media,record,{spatial:true})
  writeFileSync(path('bundle.html'),file)
  browser=await chromium.launch({executablePath:process.env.CHROME,
    args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
  const page=await browser.newPage({offline:true,reducedMotion:'reduce'})
  const errors=[]
  page.setDefaultTimeout(10000)
  page.on('pageerror',e=>errors.push(String(e)))
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.goto(pathToFileURL(path('bundle.html')).href)
  const load=async(id,name)=>{
    await page.setInputFiles('#'+id,path(name))
    await page.waitForFunction(()=>!document.querySelector('#painting').disabled)
    assert.deepEqual(errors,[])
  }
  const download=async button=>{
    const result=page.waitForEvent('download')
    await page.click('#'+button)
    return readFileSync(await (await result).path())
  }
  const measure=async button=>{
    await page.click('#'+button)
    await page.waitForSelector('#download:visible')
    return JSON.parse(await download('download'))
  }
  assert.deepEqual(errors,[])
  assert.equal(await page.textContent('#error'),'')
  assert.deepEqual(await download('save'),Buffer.from(record))
  const report=await measure('probe')
  const result=await verifyProbe(path('mail.pp'),report)
  assert.equal(result.nativeChecks,4)
  assert.equal(report.rows[0].grid.length,32*18*4)
  for(const [index,value] of [[0,128],[3,254]]){
    const bad=structuredClone(report)
    bad.rows[0].grid[index]^=value
    await assert.rejects(verifyProbe(path('mail.pp'),bad),/Spatial grid/)
  }
  const timed=await verifyProbe(path('mail.pp'),await measure('timed'))
  assert.equal(timed.samples,4)
  assert.ok(timed.nativeChecks>=1)
  await page.evaluate(()=>{
    const c=document.querySelector('canvas')
    window.ext=c.getContext('webgl2').getExtension('WEBGL_lose_context')
    ext.loseContext()
  })
  await page.waitForSelector('#controls:disabled')
  await page.evaluate(()=>ext.restoreContext())
  await page.waitForSelector('#controls:enabled')
  assert.deepEqual(await download('save'),Buffer.from(record))
  await page.click('#closer')
  await page.click('details summary')
  assert.equal(await page.inputValue('#width'),'1720')
  await page.fill('#outputWidth','86')
  await page.click('#camera button[type=submit]')
  assert.equal(await page.textContent('#error'),'')
  assert.equal((await download('save')).readUInt32LE(36),86)
  for(const id of ['north-mole','field','light','mail']){
    await load('painting',id+'.pp')
    assert.equal(await page.textContent('#error'),'')
    if(id==='field'){
      assert.equal(await page.inputValue('#outputHeight'),'536')
      await load('view','room.pr')
      assert.match(await page.textContent('#error'),/incompatible/)
      await page.fill('#sample',String((1n<<64n)-1n))
      await page.click('form button')
      assert.equal((await verifyProbe(path('field.pp'),await measure('probe'))).nativeChecks,1)
    }
  }
  await load('view','room.pr')
  assert.deepEqual(await download('save'),Buffer.from(record))
  assert.deepEqual(errors,[])
  // A device without WebGL2 must keep the previous painting and view.
  await load('painting','north-mole.pp')
  const before=await download('save')
  await page.evaluate(()=>{
    const get=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      return type==='webgl2'?null:get.call(this,type,...args)
    }
  })
  await load('painting','mail.pp')
  assert.match(await page.textContent('#error'),/WebGL2 unavailable/)
  assert.deepEqual(await download('save'),before)
  await page.click('#step')
  assert.equal(await page.inputValue('#sample'),'1')
  assert.deepEqual(errors,[])
  console.log('Offline SP01 saved views, native grids, context recovery and CPU/GPU switching passed')
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
