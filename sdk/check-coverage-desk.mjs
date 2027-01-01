// Author offline against a whole index. A gap narrower than a displayed
// pixel must remain detectable, repairable and replayable in native hosts.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import {openRegions,packRegions} from './panorama/regions.mjs'
import {painting} from './panorama/painting.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-desk-')),path=name=>join(root,name)
const west={x:23920,y:18360,width:5119,height:5600}
const east={...west,x:29040,width:5120}
const water={...west,width:10240}
const slot={...west,x:29039,width:1}
const bytes=await packRegions(painting())
const book=await openRegions({length:bytes.length,read:(i,n)=>bytes.subarray(i,i+n)})
const errors=[]
let browser
try{
  writeFileSync(path('world.pi'),bytes)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage({offline:true,viewport:{width:1080,height:855}})
  page.setDefaultTimeout(7500)
  page.on('pageerror',e=>errors.push(String(e)))
  page.on('request',req=>{if(/^https?:/.test(req.url()))errors.push(req.url())})
  const open=async source=>{
    const html=path(source+'.html')
    execFileSync(process.execPath,['sdk/offline.mjs',html,path(source)])
    await page.goto(pathToFileURL(html).href)
    await page.waitForSelector('#controls:enabled')
    await page.click('#planner summary')
  }
  const pan=async rect=>{
    await page.evaluate(rect=>{
      for(const [key,value] of Object.entries({...rect,outputWidth:256,outputHeight:140}))
        document.getElementById(key).value=value
      document.getElementById('camera').requestSubmit()
    },rect)
    await page.waitForSelector('#controls:enabled')
    assert.equal(await page.textContent('#error'),'')
  }
  async function save(button,file){
    const waiting=page.waitForEvent('download')
    await page.click(button)
    await (await waiting).saveAs(path(file))
    return readFileSync(path(file))
  }
  await open('world.pi')
  assert.ok(await page.isDisabled('#exportPlan'))
  for(const rect of [west,east]){
    await pan(rect)
    await page.click('#include')
  }
  await pan(water)
  assert.match(await page.textContent('#gaps'),/5,600 missing.*29039, 18360, 1, 5600/)
  await page.click('#gapView')
  await page.waitForSelector('#controls:enabled')
  assert.equal(await page.inputValue('#width'),'1')
  await pan(water)
  await page.click('#repair')
  assert.match(await page.textContent('#gaps'),/fully covered/)
  await page.click('#undoPlan')
  assert.match(await page.textContent('#gaps'),/5,600 missing/)
  await page.click('#redoPlan')
  await page.click('#simplify')
  assert.equal(await page.locator('#shots option').count(),1)
  assert.ok((await save('#exportPlan','merged.ps')).equals(await book.archive([water])))
  await page.click('#undoPlan')
  assert.equal(await page.locator('#shots option').count(),3)
  const expected=await book.archive([west,east,slot])
  await page.fill('#byteCap',String(expected.length-1))
  assert.ok(await page.isDisabled('#exportPlan'))
  await page.fill('#byteCap',String(expected.length))
  assert.equal(await page.isDisabled('#exportPlan'),false)
  const exported=await save('#exportPlan','output.ps')
  assert.ok(exported.equals(expected))
  await save('#save','water.pr')
  const pixels=Buffer.from(await page.evaluate(()=>{
    const c=document.querySelector('canvas')
    return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)
  }))
  const readers=[['sdk/native/out/mole'],['python3','-B','sdk/independent/regions.py']]
  if(process.env.PP_COLLECTION_LINUX)readers.push([process.env.PP_COLLECTION_LINUX])
  if(process.env.PP_COLLECTION_ARM)readers.push(['qemu-aarch64',process.env.PP_COLLECTION_ARM])
  for(const [cmd,...args] of readers){
    const rgba=execFileSync(cmd,[...args,'--region',path('output.ps'),...Object.values(water).map(String),'--request',path('water.pr')])
    assert.ok(pixels.equals(rgba),cmd)
  }
  await page.click('#removeShot')
  await page.click('#replaceShot')
  assert.match(await page.textContent('#gaps'),/fully covered/)
  await page.click('#clearShots')
  assert.ok(await page.isDisabled('#exportPlan'))
  await page.click('#undoPlan')
  assert.equal(await page.locator('#shots option').count(),2)
  await page.locator('#map').scrollIntoViewIfNeeded()
  const map=await page.locator('#map').boundingBox()
  await page.mouse.move(map.x+20,map.y+20)
  await page.mouse.down()
  await page.mouse.move(map.x+map.width/2,map.y+map.height/2)
  await page.mouse.up()
  await page.waitForSelector('#controls:enabled')
  assert.notEqual(await page.inputValue('#width'),String(water.width))
  if(process.env.PP_DESK_PREVIEW)await page.locator('#planner').screenshot({path:process.env.PP_DESK_PREVIEW})
  await open('output.ps')
  assert.equal(await page.locator('#shots option').count(),3)
  await pan(water)
  assert.match(await page.textContent('#gaps'),/fully covered/)
  await page.setViewportSize({width:390,height:844})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile overflow')
  assert.deepEqual(errors,[])
  console.log('One-column repair, byte ceiling, undo/redo, map selection and offline replay passed',exported.length,'bytes',readers.length,'readers')
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
