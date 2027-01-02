// One painting through every Studio tool, on the server people run.
import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {gunzipSync,gzipSync} from 'node:zlib'
import {chromium} from 'playwright'
import {studio} from '../serve.mjs'
import {pack} from '../../experiments/living/bundle.mjs'
import {compileProgram,openPaintingFile,LFB2,magicOf} from '../../experiments/living/lifeblood/painting-file.mjs'

const wasm=await readFile(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const scene=(width,height,id='large')=>({version:2,id,width,height,clocks:[{id:'walk'}],events:[],layers:[
  {id:'ground',kind:'plate',rect:[0,0,width,height],color:'#223344'},
  {id:'walker',kind:'pose',clock:'walk',rect:[0,0,40,60],color:'#ccddee',path:Array.from({length:6},(_,i)=>[i*30,100])}]})
const painting=(w,h)=>({name:'large.phasepaint',mimeType:'application/octet-stream',buffer:gzipSync(compileProgram(scene(w,h),{hz:12}))})
let browser,server,base
before(async()=>{
  server=studio();server.listen(0,'127.0.0.1');await once(server,'listening')
  base='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({executablePath:process.env.CHROME})
})
after(async()=>{await browser?.close();server?.close()})
async function visit(t,path,options){
  const context=await browser.newContext({viewport:{width:1280,height:850},...options})
  t.after(()=>context.close())
  const errors=[]
  context.on('page',p=>{p.setDefaultTimeout(8000);p.on('pageerror',e=>errors.push(e.message))})
  const page=await context.newPage()
  await page.goto(base+path)
  return {page,context,errors}
}
const text=(p,id)=>p.locator('#'+id).textContent()
const shot=p=>p.locator('canvas').first().evaluate(c=>c.toDataURL())
const paint=(p,colour)=>p.locator('#color').evaluate((c,v)=>{c.value=v;c.dispatchEvent(new Event('change'))},colour)
const editorReady=p=>p.waitForFunction(()=>document.querySelector('#edit-status').textContent.match(/saved edits|Recovered|Local/))
const saved=p=>p.waitForFunction(()=>document.querySelector('#edit-status').textContent.startsWith('Saved edits'))
async function download(page,id){
  const wait=page.waitForEvent('download')
  await page.click('#'+id)
  const file=await wait
  return {name:file.suggestedFilename(),bytes:await readFile(await file.path())}
}
const all={concurrency:4}

test('Studio',all,async t=>{
  await Promise.all([
  t.test('the editor opens large layered paintings and exports them',async t=>{
    const {page,errors}=await visit(t,'/experiments/living/')
    await page.waitForFunction(()=>document.querySelector('#scene').value==='last-ferry')
    for(const [w,h] of [[1720,720],[1920,1080],[1080,1920]]){
      await page.setInputFiles('#load',{name:'a.living',mimeType:'application/json',buffer:Buffer.from(await pack(scene(w,h)))})
      await page.waitForFunction(w=>document.querySelector('canvas').width===w,w)
      assert.equal(await text(page,'notice'),'')
    }
    const {name,bytes}=await download(page,'export')
    assert.equal(name,'large.phasepaint')
    assert.deepEqual(new Uint8Array(gunzipSync(bytes)),compileProgram(scene(1080,1920)))
    await page.setInputFiles('#load',{name,mimeType:'',buffer:bytes})
    await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('finished painting'))
    await page.setInputFiles('#load',{name:'plain.json',mimeType:'',buffer:Buffer.from(JSON.stringify(scene(220,200,'plain')))})
    await page.waitForFunction(()=>document.querySelector('canvas').height===200)
    assert.deepEqual(errors,[])
  }),
  t.test('edits survive a reload, undo from the keyboard and warn when unsaved',async t=>{
    const {page,errors}=await visit(t,'/experiments/living/?scene=glasswater')
    await editorReady(page)
    const original=await shot(page)
    await page.selectOption('#layer','gate-0')
    await paint(page,'#eeaa88');await saved(page)
    const edited=await shot(page)
    assert.notEqual(edited,original)
    await page.reload()
    await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('saved edits are back'))
    assert.equal(await shot(page),edited)
    await page.locator('h1').click()
    await page.keyboard.press('Control+z')
    assert.equal(await shot(page),original)
    await page.keyboard.press('Control+Shift+z')
    assert.equal(await shot(page),edited)
    await saved(page)
    await page.evaluate(()=>{document.querySelector('#recovery').open=true})
    await page.uncheck('#auto-edits')
    await page.selectOption('#layer','gate-0')
    await paint(page,'#112233')
    let warned=0
    page.on('dialog',d=>{warned++;assert.equal(d.type(),'beforeunload');d.accept()})
    await page.reload()
    assert.equal(warned,1)
    await editorReady(page)
    assert.equal(await shot(page),original,'autosave stays off once turned off')
    assert.deepEqual(errors,[])
  }),
  t.test('a second tab says when it can no longer save',async t=>{
    const {page,context,errors}=await visit(t,'/experiments/living/?scene=north-mole')
    await editorReady(page)
    const other=await context.newPage()
    await other.goto(base+'/experiments/living/?scene=north-mole')
    await editorReady(other)
    await paint(page,'#123456');await saved(page)
    await paint(other,'#654321')
    await other.waitForFunction(()=>document.querySelector('#notice').textContent.startsWith('Your edits are no longer being saved'))
    assert.deepEqual(errors,[])
  }),
  t.test('one painting travels editor, Joints, editor, Light desk and Remix',async t=>{
    const {page,context,errors}=await visit(t,'/experiments/living/?scene=north-mole')
    await editorReady(page)
    const go=async(from,button,path)=>{
      const wait=context.waitForEvent('page')
      await from.click('#'+button)
      const next=await wait
      await next.waitForURL(u=>u.pathname===path&&!u.search)
      return next
    }
    const joints=await go(page,'to-joints','/experiments/living/rig/')
    await joints.waitForFunction(()=>document.querySelector('#name').textContent==='north-mole')
    const editor=await go(joints,'to-editor','/experiments/living/')
    await editor.waitForFunction(()=>document.querySelector('#scene').options.length===1&&document.querySelector('#scene').value==='north-mole')
    const light=await go(editor,'to-light','/studio/light/')
    await light.waitForFunction(()=>document.querySelector('#scene').value==='custom')
    assert.equal(await text(light,'message'),'')
    const remix=await go(light,'to-remix','/studio/remix/')
    await remix.waitForFunction(()=>document.querySelector('#size').textContent==='96 × 48')
    assert.ok(await remix.locator('#share').isDisabled())
    for(const p of [page,joints,light,remix])assert.equal(await p.locator('.studio-bar a').count(),6)
    await remix.reload()
    await remix.waitForFunction(()=>document.querySelector('#painting').value==='last-ferry')
    assert.deepEqual(errors,[])
  }),
  t.test('the Light desk lights a large painting and undoes from the keyboard',async t=>{
    const {page,errors}=await visit(t,'/studio/light/')
    await page.waitForSelector('canvas')
    await page.setInputFiles('#file',painting(900,960))
    await page.waitForFunction(()=>document.querySelector('canvas').width===900)
    const before=await shot(page)
    await page.locator('#exposure').fill('2');await page.locator('#exposure').press('Tab')
    assert.notEqual(await shot(page),before)
    await page.locator('h1').click();await page.keyboard.press('Control+z')
    assert.equal(await shot(page),before)
    const {name,bytes}=await download(page,'bake')
    assert.equal(name,'lit.phasepaint')
    assert.equal(magicOf(new Uint8Array(gunzipSync(bytes))),LFB2)
    assert.deepEqual(errors,[])
  }),
  t.test('the player opens every format and keeps its errors on screen',async t=>{
    const {page,errors}=await visit(t,'/web/')
    const open=f=>page.setInputFiles('input[type=file]',f)
    await page.waitForSelector('canvas')
    await open({name:'bad.phasepaint',mimeType:'',buffer:Buffer.from('nonsense')})
    await page.waitForFunction(()=>document.querySelector('#error').textContent)
    await page.waitForTimeout(1500)
    assert.match(await text(page,'error'),/not a Phasepaint painting/)
    assert.match(await page.locator('output').textContent(),/draws\/s/,'the old painting keeps playing')
    for(const [f,w,h] of [[painting(900,960),900,960],['experiments/living/ferry/last-ferry.qfp.gz',160,80],['blood-native/packs/demo.qfp.gz',1720,720]]){
      await open(f)
      await page.waitForFunction(([w,h])=>{const c=document.querySelector('canvas');return c.width===w&&c.height===h},[w,h])
      assert.equal(await text(page,'error'),'')
    }
    await open(painting(900,960))
    await page.waitForFunction(()=>document.querySelector('canvas').width===900)
    const first=await shot(page)
    await page.waitForFunction(old=>document.querySelector('canvas').toDataURL()!==old,first)
    assert.deepEqual(errors,[])
  }),
  t.test('a remix is shared by link and saved as a playable painting',async t=>{
    const {page,errors}=await visit(t,'/studio/remix/',{reducedMotion:'reduce'})
    await page.waitForFunction(()=>document.querySelector('#size').textContent==='160 × 80')
    const before=await shot(page)
    await page.locator('#hue').fill('90')
    await page.locator('#swatches input').nth(2).fill('#ff0000')
    await page.locator('#speeds select').first().selectOption('5')
    await page.click('#shapes [value=portrait]')
    await page.locator('#position').fill('250')
    await page.waitForFunction(()=>document.querySelector('#size').textContent==='45 × 80')
    const after=await shot(page)
    assert.notEqual(after,before)
    const copy=await (await page.context().newPage())
    await copy.emulateMedia({reducedMotion:'reduce'})
    await copy.goto(page.url())
    await copy.waitForFunction(()=>document.querySelector('#size').textContent==='45 × 80')
    assert.equal(await shot(copy),after)
    const {name,bytes}=await download(page,'save')
    assert.equal(name,'last-ferry-remix.phasepaint')
    const art=await openPaintingFile(wasm,new Uint8Array(gunzipSync(bytes)))
    const shown=await page.locator('canvas').evaluate(c=>[...c.getContext('2d').getImageData(0,0,c.width,c.height).data])
    assert.deepEqual([...art.draw(0)],shown)
    const poster=await download(page,'poster')
    assert.equal(poster.bytes.readUInt32BE(16),45*36)
    await copy.goto(base+'/studio/remix/#p=last-ferry&h=oops')
    await copy.reload()
    await copy.waitForFunction(()=>document.querySelector('#notice').textContent.includes('damaged'))
    assert.equal(await text(copy,'size'),'160 × 80')
    assert.deepEqual(errors,[])
  }),
  t.test('ambient follows the clock, the weather and a shared location',async t=>{
    const {page,context,errors}=await visit(t,'/studio/ambient/?time=12:00',{reducedMotion:'reduce',
      geolocation:{latitude:60.16952,longitude:24.93545},permissions:['geolocation']})
    const asked=[]
    await context.route('https://api.open-meteo.com/**',r=>{asked.push(r.request().url());return r.fulfill({json:{current:{weather_code:73}},headers:{'access-control-allow-origin':'*'}})})
    await page.waitForFunction(()=>document.querySelector('#time').textContent==='12:00')
    const noon=await shot(page)
    assert.deepEqual(asked,[],'nothing is sent until asked')
    await page.selectOption('#weather','local')
    await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('snow'))
    assert.deepEqual(asked,['https://api.open-meteo.com/v1/forecast?latitude=60.2&longitude=24.9&current=weather_code'])
    await page.goto(base+'/studio/ambient/?time=23:30&weather=rain&clean')
    await page.waitForFunction(()=>document.querySelector('#time').textContent==='23:30')
    assert.notEqual(await shot(page),noon)
    assert.equal(await page.locator('#panel').evaluate(e=>getComputedStyle(e).pointerEvents),'none')
    assert.deepEqual(errors,[])
  }),
  t.test('every tool fits a phone',async t=>{
    const {page}=await visit(t,'/studio/remix/',{viewport:{width:375,height:780}})
    for(const path of ['/studio/remix/','/studio/ambient/','/studio/light/','/experiments/living/','/experiments/living/rig/']){
      await page.goto(base+path)
      await page.waitForSelector('.studio-bar a')
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path)
    }
  })])
})
